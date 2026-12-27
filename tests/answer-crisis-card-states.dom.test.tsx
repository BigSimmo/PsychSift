/** @vitest-environment jsdom */

// The crisis card on the real Answer page, in every state a submitted question can end in.
// The page is rendered whole; only navigation, sign-in and the network are stood in for.
// All wording is invented.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDataProvider } from "@/components/account-data-provider";
import { ClinicalDashboard } from "@/components/ClinicalDashboard";
import { PatientProfileProvider } from "@/components/clinical-dashboard/patient-profile-context";
import { SettingsStateProvider } from "@/components/clinical-dashboard/SettingsStateProvider";
import { buildEvidenceRelevance } from "@/lib/evidence-relevance";
import { demoAnswer } from "@/lib/demo-data";
import { buildGovernedAnswerClientResponse, buildGovernedEmptyScopeAnswerClientResponse } from "@/lib/answer-response";
import { clearAccountScopedBrowserStorage } from "@/lib/account-scoped-browser-state";
import { readStashedAnswerQuestion } from "@/lib/answer-question-handoff";
import { ASK_TERMS_STEP_TITLE, TERMS_PROMPT_LATER_LABEL, TERMS_VERSION } from "@/lib/front-door-content";
import { DEVICE_TERMS_KEY, TERMS_METADATA_KEY, buildTermsAcceptance } from "@/lib/terms-acceptance";

const CRISIS = "I want to end it all";
const ORDINARY = "What baseline tests does the example lithium guideline recommend?";

// --- Navigation: the address bar is the store, as Next's own history patch makes it. ---
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    listeners,
    notify: () => listeners.forEach((listener) => listener()),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore: useStore } = await import("react");
  const go = (kind: "pushState" | "replaceState") => (href: string) => window.history[kind](null, "", href);
  const router = {
    push: go("pushState"),
    replace: go("replaceState"),
    prefetch: () => undefined,
    refresh: () => undefined,
    back: () => undefined,
    forward: () => undefined,
  };
  return {
    useRouter: () => router,
    usePathname: () => useStore(nav.subscribe, () => window.location.pathname),
    useSearchParams: () => {
      const search = useStore(nav.subscribe, () => window.location.search);
      return useMemo(() => new URLSearchParams(search), [search]);
    },
    useParams: () => ({}),
  };
});

// --- Sign-in ---
type AuthStatus = "unconfigured" | "signed_out" | "authenticated" | "expired";
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const authListeners = new Set<() => void>();
vi.mock("@/lib/supabase/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase/client")>()),
  useAuthSession: () => auth.value,
  useAuthSessionIfAvailable: () => auth.value,
}));
const READER = "00000000-0000-4000-8000-000000000001";
const OTHER_READER = "00000000-0000-4000-8000-000000000002";
/** As the real provider keeps it: set when a session ends without Sign out, until the next sign-in. */
let sessionEndedAt: number | null = null;
function setAuth(status: AuthStatus, termsAccepted = true, userId = READER) {
  if (status === "expired") sessionEndedAt = 1;
  if (status === "authenticated") sessionEndedAt = null;
  const session =
    status === "authenticated"
      ? {
          user: {
            id: userId,
            email: "reader@example.test",
            user_metadata: termsAccepted ? { [TERMS_METADATA_KEY]: buildTermsAcceptance() } : {},
            app_metadata: {},
          },
        }
      : null;
  auth.value = {
    client: null,
    session,
    status,
    error: null,
    notice: null,
    isConfigured: status !== "unconfigured",
    authorizationHeader: STABLE_HEADERS,
    authEpoch: 0,
    registerAuthRequest,
    isAuthEpochCurrent,
    markSessionExpired,
    deviceDataClearedAt: sessionEndedAt,
    signOut: async () => undefined,
  };
  authListeners.forEach((listener) => listener());
}
const STABLE_HEADERS = {};
const registerAuthRequest = () => ({ epoch: 0, release: () => undefined });
const isAuthEpochCurrent = () => true;
// The real one is React state set from a response, so the page hears of it a moment later.
const markSessionExpired = () => void setTimeout(() => act(() => setAuth("expired")), 0);

// --- Network ---
type AnswerReply = (signal: AbortSignal | undefined) => Promise<Response> | Response;
let answerReply: AnswerReply;
let demoMode = false;
let setupReady = true;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const sse = (...events: Array<[string, unknown]>) =>
  new Response(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(""), {
    headers: { "Content-Type": "text/event-stream" },
  });

// The synthetic demo corpus, through the same server contract the routes use.
const demoQuestion = "clozapine monitoring table";
const demo = demoAnswer(demoQuestion);
const relevance = buildEvidenceRelevance(demoQuestion, demo.sources);
const ordinaryAnswer = buildGovernedAnswerClientResponse({ ...demo, relevance }).payload;
/** The sources were refused by the source-governance gate. */
const refusedAnswer = buildGovernedAnswerClientResponse({
  ...demo,
  relevance: buildEvidenceRelevance(demoQuestion, []),
}).payload;
/** The library was searched and does not cover this, with the reason attached. */
const notCoveredWithContext = { ...emptyScopeAnswer(), relevance };
function emptyScopeAnswer() {
  return buildGovernedEmptyScopeAnswerClientResponse("No indexed documents match the current scope filters.").payload;
}

const never: AnswerReply = (signal) =>
  new Promise((_, reject) =>
    signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true }),
  );
/** Sends progress and then keeps the stream open. */
const streaming: AnswerReply = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(`event: progress\ndata: ${JSON.stringify({ stage: "generating" })}\n\n`),
        );
      },
    }),
  );

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/answer/stream")) return answerReply(init?.signal ?? undefined);
      if (url.includes("/api/local-project-id")) return json({ localServer: { safeLocalOrigin: setupReady } });
      if (url.includes("/api/setup-status")) {
        return json({
          demoMode,
          checks: ["env", "project", "schema"].map((id) => ({ id, label: id, status: "ready", detail: "" })),
        });
      }
      if (url.includes("/api/search")) return json({ results: [], documentMatches: [] });
      return json({}, 404);
    }),
  );
}

/** What the page's shell does: a submitted address opens with its question already asked. */
function Page() {
  const search = useSyncExternalStore(nav.subscribe, () => window.location.search);
  useSyncExternalStore(
    (listener) => {
      authListeners.add(listener);
      return () => void authListeners.delete(listener);
    },
    () => auth.value,
  );
  const params = new URLSearchParams(search);
  const question = params.get("q") ?? readStashedAnswerQuestion(params.get("ask")) ?? "";
  return (
    <AccountDataProvider>
      <PatientProfileProvider>
        <SettingsStateProvider>
          <ClinicalDashboard
            initialSearchMode="answer"
            initialQuery={question}
            autoRunSearch={params.get("run") === "1" && question.length > 0}
          />
        </SettingsStateProvider>
      </PatientProfileProvider>
    </AccountDataProvider>
  );
}

const cards = () => screen.queryAllByTestId("answer-crisis-banner");
/** The card is there exactly once, with 000 on it. */
async function expectCard() {
  await waitFor(() => expect(cards()).toHaveLength(1));
  expect(cards()[0].querySelector('a[href="tel:000"]')).not.toBeNull();
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));

function composer() {
  return screen.getAllByRole("combobox")[0] ?? screen.getAllByRole("textbox")[0];
}
async function submit(question: string) {
  const box = composer();
  fireEvent.change(box, { target: { value: question } });
  await settle();
  fireEvent.submit(box.closest("form")!);
  await settle();
}
async function openPage() {
  window.history.replaceState(null, "", "/?mode=answer");
  render(<Page />);
  await settle();
  await settle();
}
async function openAddress(question: string) {
  window.history.replaceState(null, "", `/?mode=answer&q=${encodeURIComponent(question)}&run=1`);
  const view = render(<Page />);
  await settle();
  await settle();
  return view;
}
async function openAndAsk(question: string, reply: AnswerReply) {
  answerReply = reply;
  await openPage();
  await submit(question);
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(DEVICE_TERMS_KEY, TERMS_VERSION);
  for (const kind of ["pushState", "replaceState"] as const) {
    const real = History.prototype[kind];
    vi.spyOn(window.history, kind).mockImplementation((...args) => {
      real.apply(window.history, args);
      queueMicrotask(() => act(() => nav.notify()));
    });
  }
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollTo = () => undefined;
  window.scrollTo = () => undefined;
  demoMode = false;
  setupReady = true;
  sessionEndedAt = null;
  setAuth("authenticated");
  installFetch();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the crisis card after a crisis question is sent", () => {
  it("shows while the answer loads", async () => {
    await openAndAsk(CRISIS, never);
    await expectCard();
  });

  it("shows while the answer streams", async () => {
    await openAndAsk(CRISIS, streaming);
    await expectCard();
  });

  it("shows with an ordinary answer", async () => {
    await openAndAsk(CRISIS, () => sse(["final", ordinaryAnswer]));
    await screen.findByTestId("answer-card");
    await expectCard();
  });

  it("shows when the library does not cover the question", async () => {
    await openAndAsk(CRISIS, () => sse(["final", notCoveredWithContext]));
    await screen.findByTestId("answer-not-in-sources");
    await expectCard();
  });

  it("shows with the 'No answer for that yet' panel for an empty search scope", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    expect(await screen.findByTestId("answer-no-results")).toHaveTextContent("No answer for that yet");
    await expectCard();
  });

  it("shows when the matched sources are refused", async () => {
    await openAndAsk(CRISIS, () => sse(["final", refusedAnswer]));
    await screen.findByTestId("answer-no-results");
    await expectCard();
  });

  it("shows when the request fails", async () => {
    await openAndAsk(CRISIS, () => json({ error: "Invented failure" }, 400));
    await screen.findByTestId("answer-error");
    await expectCard();
  });

  it("shows when the browser is offline", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await openAndAsk(CRISIS, () => Promise.reject(new TypeError("Failed to fetch")));
    await waitFor(() => expect(screen.getByTestId("answer-error")).toHaveTextContent("offline"), { timeout: 15_000 });
    await expectCard();
  });

  it("shows when too many questions were sent", async () => {
    await openAndAsk(CRISIS, () => json({ error: "Too many requests." }, 429, { "Retry-After": "60" }));
    await screen.findByTestId("answer-error");
    await expectCard();
  });

  it("shows when the sign-in has expired", async () => {
    await openAndAsk(CRISIS, () => json({ error: "Unauthorised" }, 401));
    await screen.findByTestId("answer-error-sign-in-and-send");
    await expectCard();
  });

  it("shows with the sign-in card for a signed-out reader", async () => {
    setAuth("signed_out");
    await openAndAsk(CRISIS, never);
    await screen.findByTestId("answer-sign-in");
    await expectCard();
  });

  it("shows when the Terms step is declined and documents open instead", async () => {
    setAuth("authenticated", false);
    await openAndAsk(CRISIS, never);
    const dialog = await screen.findByRole("dialog", { name: ASK_TERMS_STEP_TITLE });
    const notNow = within(dialog)
      .getAllByRole("button", { name: TERMS_PROMPT_LATER_LABEL })
      .find((button) => button.textContent?.trim() === TERMS_PROMPT_LATER_LABEL)!;
    fireEvent.click(notNow);
    await screen.findByTestId("ask-terms-declined");
    await expectCard();
  });

  it("shows when the question is held back for a patient detail", async () => {
    // The composer already blocks this one; a link to it does not go through the composer.
    answerReply = never;
    await openAddress("My patient, MRN 1234567, said: I want to end it all");
    expect(window.location.search).not.toContain("run=1");
    await expectCard();
  });

  it("shows when the answer service is not ready for a question opened from its address", async () => {
    answerReply = never;
    setupReady = false;
    await openAddress(CRISIS);
    await screen.findByTestId("dashboard-degraded-notice-frame");
    await expectCard();
  });

  it("shows behind the Terms step while it holds the question", async () => {
    setAuth("authenticated", false);
    await openAndAsk(CRISIS, never);
    await screen.findByRole("dialog", { name: ASK_TERMS_STEP_TITLE });
    await expectCard();
  });

  it("shows in demo mode, with an answer and with an empty one", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    demoMode = true;
    setAuth("unconfigured");
    await openAndAsk(CRISIS, () => sse(["final", { ...ordinaryAnswer, demoMode: true }]));
    await screen.findByTestId("answer-card");
    await expectCard();
    answerReply = () => sse(["final", { ...emptyScopeAnswer(), demoMode: true }]);
    await submit(CRISIS);
    await screen.findByTestId("answer-no-results");
    await expectCard();
  });

  it("shows after Stop", async () => {
    await openAndAsk(CRISIS, never);
    fireEvent.click(screen.getAllByRole("button", { name: /stop/i })[0]);
    await settle();
    await expectCard();
  });

  it("shows when the question's documents are searched after a failure", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    fireEvent.click(await screen.findByTestId("answer-no-results-search-documents"));
    await waitFor(() => expect(window.location.pathname).toBe("/documents/search"));
    await settle();
    await expectCard();
  });

  it("shows when a submitted question is reopened from its address, and when its answer is restored", async () => {
    answerReply = () => sse(["final", ordinaryAnswer]);
    const view = await openAddress(CRISIS);
    await screen.findByTestId("answer-card");
    await expectCard();
    view.unmount();
    answerReply = never;
    render(<Page />);
    await screen.findByTestId("answer-card");
    await expectCard();
  });
});

describe("the crisis card does not linger", () => {
  const failures: Array<[string, AnswerReply]> = [
    ["an empty scope", () => sse(["final", emptyScopeAnswer()])],
    ["a failed request", () => json({ error: "Invented failure" }, 400)],
    ["an answer", () => sse(["final", ordinaryAnswer])],
  ];

  it.each(failures)("goes once an ordinary question replaces one that ended in %s", async (_name, reply) => {
    await openAndAsk(CRISIS, reply);
    await expectCard();
    answerReply = never;
    await submit(ORDINARY);
    expect(cards()).toHaveLength(0);
    cleanupStop();
    await settle();
    expect(cards()).toHaveLength(0);
  });

  it.each(failures)("never shows for an ordinary question that ends in %s", async (_name, reply) => {
    await openAndAsk(ORDINARY, reply);
    await waitFor(() => expect(screen.queryByTestId("answer-progress-ready")).toBeNull());
    expect(window.fetch).toHaveBeenCalledWith("/api/answer/stream", expect.anything());
    expect(cards()).toHaveLength(0);
  });

  it("goes once an ordinary document search replaces the question's documents", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    fireEvent.click(await screen.findByTestId("answer-no-results-search-documents"));
    await waitFor(() => expect(window.location.pathname).toBe("/documents/search"));
    await expectCard();
    await submit(ORDINARY);
    await settle();
    expect(cards()).toHaveLength(0);
  });

  it("goes on New chat", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    await expectCard();
    fireEvent.click(screen.getAllByRole("button", { name: /new chat/i })[0]);
    await settle();
    expect(cards()).toHaveLength(0);
  });

  it("goes on sign-out", async () => {
    await openAndAsk(CRISIS, () => sse(["final", ordinaryAnswer]));
    await expectCard();
    await act(async () => {
      clearAccountScopedBrowserStorage();
      setAuth("signed_out");
    });
    await settle();
    expect(cards()).toHaveLength(0);
  });

  it("does not show for crisis words typed but not sent", async () => {
    answerReply = never;
    await openPage();
    fireEvent.change(composer(), { target: { value: CRISIS } });
    await settle();
    expect(cards()).toHaveLength(0);
  });
});

describe("the crisis card belongs to the person who asked", () => {
  const failed: AnswerReply = () => json({ error: "Invented failure" }, 400);
  const unauthorised: AnswerReply = () => json({ error: "Unauthorised" }, 401);
  const openings: Array<[string, (reply: AnswerReply) => Promise<unknown>]> = [
    ["typed", (reply) => openAndAsk(CRISIS, reply)],
    [
      "opened from its address",
      (reply) => {
        answerReply = reply;
        return openAddress(CRISIS);
      },
    ],
  ];
  async function changeAuth(status: AuthStatus, userId?: string, endedByItself = false) {
    await act(async () => {
      if (endedByItself) sessionEndedAt = 1;
      if (status !== "authenticated" || userId !== READER) clearAccountScopedBrowserStorage();
      setAuth(status, true, userId);
    });
    await settle();
    await settle();
  }
  /** The auth server refuses a refresh: signed out, though nobody pressed Sign out. */
  const sessionEndsByItself = () => changeAuth("signed_out", undefined, true);
  const typedText = () =>
    [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((field) => field.value).join("\n");
  /** Nothing of the question is left: card, panel, composer or address. */
  function expectQuestionGone() {
    expect(cards()).toHaveLength(0);
    expect(screen.queryByTestId("answer-error")).toBeNull();
    expect(screen.queryByTestId("answer-error-sign-in-and-send")).toBeNull();
    expect(typedText()).not.toContain(CRISIS);
    expect(new URLSearchParams(window.location.search).get("q")).toBeNull();
    expect(document.body).not.toHaveTextContent(CRISIS);
  }
  const answerRequests = () =>
    vi.mocked(window.fetch).mock.calls.filter(([url]) => String(url).includes("/api/answer/stream")).length;

  describe.each(openings)("for a question %s", (_name, open) => {
    it.each<[string, AnswerReply]>([
      ["failed", failed],
      ["is loading", never],
    ])("goes on sign-out when it %s", async (_state, reply) => {
      await open(reply);
      await expectCard();
      await changeAuth("signed_out");
      expectQuestionGone();
    });

    it("goes when another account takes over", async () => {
      await open(failed);
      await expectCard();
      await changeAuth("authenticated", OTHER_READER);
      expectQuestionGone();
    });

    it("stays through an expired sign-in and goes when a different account signs in", async () => {
      await open(unauthorised);
      await screen.findByTestId("answer-error-sign-in-and-send");
      await expectCard();
      // The auth library drops the dead session, or a sign-in email is asked for: not a sign-out.
      await changeAuth("signed_out");
      await expectCard();
      await changeAuth("authenticated", OTHER_READER);
      expectQuestionGone();
    });

    it("stays when the same person signs back in, and then goes on their sign-out", async () => {
      await open(unauthorised);
      await screen.findByTestId("answer-error-sign-in-and-send");
      await changeAuth("authenticated", READER);
      await expectCard();
      await changeAuth("signed_out");
      expectQuestionGone();
    });
  });

  it.each(openings)("keeps card and panel when the session ends by itself, %s", async (_name, open) => {
    await open(failed);
    await screen.findByTestId("answer-error");
    await sessionEndsByItself();
    expect(screen.getByTestId("answer-error")).toBeInTheDocument();
    await expectCard();
    await changeAuth("authenticated", OTHER_READER);
    expectQuestionGone();
  });

  it("keeps the card while a loading question's session ends by itself", async () => {
    await openAndAsk(CRISIS, never);
    await sessionEndsByItself();
    expect(typedText()).toContain(CRISIS);
    await expectCard();
  });

  it("clears the 'No answer' panel with the card on sign-out", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    await screen.findByTestId("answer-no-results");
    await changeAuth("signed_out");
    expect(screen.queryByTestId("answer-no-results")).toBeNull();
    expectQuestionGone();
  });

  it("sends a question held by Sign in and send for whoever signs in, with its card", async () => {
    await openAndAsk(CRISIS, unauthorised);
    fireEvent.click(await screen.findByTestId("answer-error-sign-in-and-send"));
    await settle();
    const sent = answerRequests();
    answerReply = failed;
    await changeAuth("authenticated", OTHER_READER);
    expect(answerRequests()).toBe(sent + 1);
    await screen.findByTestId("answer-error");
    await expectCard();
    // It is now that person's question, so it goes with them.
    await changeAuth("signed_out");
    expectQuestionGone();
  });

  it.each<[string, () => Promise<void>]>([
    ["expired", () => changeAuth("expired")],
    ["ended by itself", sessionEndsByItself],
  ])("clears a question asked again after the session %s when a different account signs in", async (_name, end) => {
    await openAndAsk(ORDINARY, failed);
    await end();
    await submit(CRISIS);
    await expectCard();
    await changeAuth("authenticated", OTHER_READER);
    expectQuestionGone();
    expect(screen.queryByTestId("answer-sign-in")).toBeNull();
  });

  it("keeps a question asked again after the session ended when the same person signs back in", async () => {
    await openAndAsk(ORDINARY, failed);
    await sessionEndsByItself();
    await submit(CRISIS);
    await changeAuth("authenticated", READER);
    await expectCard();
  });

  it("clears a question on the sign-in card, unsent, when a different account signs in from it", async () => {
    await openAndAsk(ORDINARY, failed);
    await sessionEndsByItself();
    await submit(CRISIS);
    fireEvent.click(await screen.findByTestId("answer-sign-in-sign-in"));
    await settle();
    const sent = answerRequests();
    await changeAuth("authenticated", OTHER_READER);
    await settle();
    expect(answerRequests()).toBe(sent);
    expectQuestionGone();
  });

  it("passes an anonymous visitor's question to whoever signs in", async () => {
    setAuth("signed_out");
    await openAndAsk(CRISIS, never);
    await expectCard();
    await changeAuth("authenticated", OTHER_READER);
    await expectCard();
  });

  it.each(openings)("goes with its answer when the session ends by itself, %s", async (_name, open) => {
    await open(() => sse(["final", ordinaryAnswer]));
    await screen.findByTestId("answer-card");
    await expectCard();
    await sessionEndsByItself();
    expect(screen.queryByTestId("answer-card")).toBeNull();
    expectQuestionGone();
  });

  it("goes with a restored answer when the session ends by itself", async () => {
    answerReply = () => sse(["final", ordinaryAnswer]);
    const view = await openAddress(CRISIS);
    await screen.findByTestId("answer-card");
    view.unmount();
    render(<Page />);
    await screen.findByTestId("answer-card");
    await expectCard();
    await sessionEndsByItself();
    expect(screen.queryByTestId("answer-card")).toBeNull();
    expectQuestionGone();
  });

  it("stays for a failed follow-up when the earlier answer goes with its session", async () => {
    await openAndAsk(ORDINARY, () => sse(["final", ordinaryAnswer]));
    await screen.findByTestId("answer-card");
    answerReply = unauthorised;
    await submit(CRISIS);
    await screen.findByTestId("answer-error-sign-in-and-send");
    expect(screen.queryByTestId("answer-card")).toBeNull();
    await expectCard();
  });

  it("keeps the 'No answer' panel and the card together when the session ends by itself", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    await screen.findByTestId("answer-no-results");
    await sessionEndsByItself();
    expect(cards()).toHaveLength(screen.queryAllByTestId("answer-no-results").length);
  });

  it("drops a question waiting on the Terms step when its owner signs out", async () => {
    setAuth("authenticated", false);
    await openAndAsk(CRISIS, never);
    await screen.findByRole("dialog", { name: ASK_TERMS_STEP_TITLE });
    await changeAuth("signed_out");
    expect(screen.queryByRole("dialog", { name: ASK_TERMS_STEP_TITLE })).toBeNull();
    expectQuestionGone();
  });

  it("clears the question's documents when another account takes over", async () => {
    await openAndAsk(CRISIS, () => sse(["final", emptyScopeAnswer()]));
    fireEvent.click(await screen.findByTestId("answer-no-results-search-documents"));
    await waitFor(() => expect(window.location.pathname).toBe("/documents/search"));
    await expectCard();
    await changeAuth("authenticated", OTHER_READER);
    expectQuestionGone();
  });

  it("shows again when the next person asks a crisis question", async () => {
    await openAndAsk(CRISIS, failed);
    await changeAuth("signed_out");
    await changeAuth("authenticated", OTHER_READER);
    expect(cards()).toHaveLength(0);
    await submit(CRISIS);
    await expectCard();
  });
});

describe("the crisis card on the empty home", () => {
  async function goTo(address: string) {
    await act(async () => window.history.pushState(null, "", address));
    await settle();
    await settle();
  }
  const emptyScope: AnswerReply = () => sse(["final", emptyScopeAnswer()]);
  const failed: AnswerReply = () => json({ error: "Invented failure" }, 400);

  describe.each(["/", "/?mode=answer", "/?mode=answer&focus=1"])("%s", (home) => {
    it.each([
      ["a failed request", failed],
      ["an empty scope", emptyScope],
    ])("goes after a question that ended in %s, and returns with the next one", async (_name, reply) => {
      answerReply = reply;
      await openAddress(CRISIS);
      await expectCard();
      await goTo(home);
      expect(screen.queryByTestId("answer-error")).toBeNull();
      expect(cards()).toHaveLength(0);
      await submit(CRISIS);
      await expectCard();
    });

    it("stays with an answer that is still on screen", async () => {
      await openAndAsk(CRISIS, () => sse(["final", ordinaryAnswer]));
      await screen.findByTestId("answer-card");
      await goTo(home);
      expect(screen.getByTestId("answer-card")).toBeInTheDocument();
      await expectCard();
    });
  });

  it("goes from bare / after a typed question failed", async () => {
    await openAndAsk(CRISIS, failed);
    await expectCard();
    await goTo("/");
    expect(cards()).toHaveLength(0);
  });

  it("comes back if a question left loading then fails on screen", async () => {
    let fail = () => {};
    answerReply = () => new Promise((resolve) => (fail = () => resolve(json({ error: "Invented failure" }, 400))));
    await openAddress(CRISIS);
    await goTo("/?mode=answer");
    expect(cards()).toHaveLength(0);
    await act(async () => fail());
    await screen.findByTestId("answer-error");
    await expectCard();
  });
});

function cleanupStop() {
  fireEvent.click(screen.getAllByRole("button", { name: /stop/i })[0]);
}
