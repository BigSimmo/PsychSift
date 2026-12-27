/**
 * The WA crisis numbers must stay on screen while an Answer-mode reply is still loading, and when
 * the library turns out not to cover the question. Renders the real dashboard with a synthetic
 * question; every network call is stubbed.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The crisis wording is deliberately in the last sentence, not the first.
const question = "What should I monitor on lithium? I have not been sleeping. I want to kill myself.";
const searchParams = new URLSearchParams({ mode: "answer", q: question, run: "1" });
const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => searchParams,
}));

// A signed-in clinician who has accepted the current Terms, so the question is really sent.
vi.mock("@/lib/supabase/client", async (importOriginal) => {
  const { TERMS_METADATA_KEY } = await import("@/lib/terms-acceptance");
  const { TERMS_VERSION } = await import("@/lib/front-door-content");
  const auth = {
    client: null,
    status: "authenticated",
    session: {
      user: {
        id: "synthetic-user",
        email: "clinician@example.test",
        app_metadata: {},
        user_metadata: {
          [TERMS_METADATA_KEY]: { version: TERMS_VERSION, acceptedAt: "2026-10-18T00:00:00.000Z" },
        },
      },
    },
    authEpoch: 1,
    authorizationHeader: { Authorization: "Bearer synthetic" },
    registerAuthRequest: () => ({ epoch: 1, release: () => undefined }),
    isAuthEpochCurrent: () => true,
    markSessionExpired: () => undefined,
  };
  return {
    ...(await importOriginal<typeof import("@/lib/supabase/client")>()),
    useAuthSession: () => auth,
  };
});

import { AccountDataProvider } from "@/components/account-data-provider";
import { SettingsStateProvider } from "@/components/clinical-dashboard/SettingsStateProvider";
import { ClinicalDashboard } from "@/components/ClinicalDashboard";
import { buildEvidenceRelevance } from "@/lib/evidence-relevance";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

/** A local demo-mode server whose answer stream is supplied by the test. */
function stubServer(answerStream: () => Response | Promise<Response>) {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.startsWith("/api/answer/stream")) return answerStream();
      if (url.startsWith("/api/local-project-id")) return json({ localServer: { safeLocalOrigin: true } });
      if (url.startsWith("/api/setup-status")) return json({ demoMode: true, checks: [] });
      return json({ demoMode: true });
    }),
  );
  return requests;
}

const askDashboard = () =>
  render(
    <AccountDataProvider>
      <SettingsStateProvider>
        <ClinicalDashboard initialSearchMode="answer" initialQuery={question} autoRunSearch />
      </SettingsStateProvider>
    </AccountDataProvider>,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("Answer mode crisis numbers", () => {
  it("shows them while the answer is still loading", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    const requests = stubServer(() => new Promise<Response>(() => undefined));
    askDashboard();

    await waitFor(() => expect(requests).toContain("/api/answer/stream"), { timeout: 15_000 });
    expect(await screen.findByTestId("answer-crisis-banner")).toHaveTextContent("call 000");
  });

  it("keeps them when the question is not covered by the library", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    const notCovered = {
      answer: "This question is not covered by the library.",
      grounded: false,
      confidence: "unsupported",
      citations: [],
      sources: [],
      // The server sends a relevance verdict with an unsupported answer, even with no sources.
      relevance: buildEvidenceRelevance(question, []),
    };
    stubServer(
      () =>
        new Response(`event: final\ndata: ${JSON.stringify(notCovered)}\n\n`, {
          headers: { "Content-Type": "text/event-stream" },
        }),
    );
    askDashboard();

    await screen.findAllByText(/not covered by the library/i, undefined, { timeout: 15_000 });
    expect(screen.getByTestId("answer-crisis-banner")).toHaveTextContent("call 000");
  });
});
