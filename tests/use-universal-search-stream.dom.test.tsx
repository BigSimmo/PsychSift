import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  groupIsWorthShowing,
  useUniversalSearch,
  clearUniversalSearchCacheForTests,
  setPatientCheckLoadForTests,
} from "@/components/clinical-dashboard/use-universal-search";
import { TERMS_ACCEPTED_EVENT } from "@/lib/terms-acceptance";
import type { UniversalSearchGroup, UniversalSearchResponse } from "@/lib/universal-search";
import type { UniversalSearchStreamEvent } from "@/lib/universal-search-stream";
import { searchRequestTimeoutMs } from "@/components/clinical-dashboard/search-utils";

const authSession = vi.hoisted(() => ({
  authorizationHeader: { Authorization: "Bearer universal-search-test" },
}));

vi.mock("@/lib/supabase/client", () => ({
  useAuthSession: () => authSession,
}));

const encoder = new TextEncoder();

function controlledNdjsonResponse() {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const cancelled = vi.fn();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(streamController) {
        controller = streamController;
      },
      cancel(reason) {
        cancelled(reason);
      },
    }),
    { headers: { "Content-Type": "application/x-ndjson; charset=utf-8" } },
  );

  return {
    response,
    cancelled,
    write(event: UniversalSearchStreamEvent) {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    },
    close() {
      controller.close();
    },
  };
}

function searchGroup(kind: "medications" | "tools", title: string): UniversalSearchGroup {
  return {
    kind,
    total: 1,
    latencyMs: 4,
    items: [
      {
        id: `${kind}-${title.toLowerCase().replaceAll(" ", "-")}`,
        kind,
        title,
        href: `/${kind}/${title.toLowerCase().replaceAll(" ", "-")}`,
        score: 10,
      },
    ],
  };
}

// The request waits for the patient-detail check to load (design audit D-03), so a started
// request is the debounce plus that import.
async function startDebouncedRequest() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
    await vi.dynamicImportSettled();
  });
}

async function flushStream() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.useFakeTimers();
  clearUniversalSearchCacheForTests();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearUniversalSearchCacheForTests();
});

describe("useUniversalSearch NDJSON integration", () => {
  it("bounds stalled headers even when fetch ignores abort, and refetches the same query after reopening", async () => {
    const query = "synthetic bounded header search";
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    const { result, rerender } = renderHook(
      ({ enabled }) => useUniversalSearch({ query, enabled, contextMode: "answer" }),
      { initialProps: { enabled: true } },
    );
    await startDebouncedRequest();
    const signal = fetchMock.mock.calls[0][1]?.signal;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs);
    });
    expect(signal?.aborted).toBe(true);
    expect(result.current).toMatchObject({ loading: false, query, groups: [] });
    expect(result.current.error).toMatch(/timed out|took longer/i);

    const group = searchGroup("tools", "Recovered reference");
    fetchMock.mockResolvedValueOnce(
      new Response(
        `${JSON.stringify({
          type: "complete",
          response: { query, groups: [group], tookMs: 2 },
        })}\n`,
      ),
    );
    rerender({ enabled: false });
    rerender({ enabled: true });
    await startDebouncedRequest();
    await flushStream();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ loading: false, groups: [group] });
    expect(result.current.error).toBeUndefined();
  });

  it("does not show an expired completed result beside a timeout on refetch", async () => {
    const query = "synthetic expired cache timeout search";
    const staleGroup = searchGroup("tools", "Expired reference");
    fetchMock.mockResolvedValueOnce(
      new Response(
        `${JSON.stringify({
          type: "complete",
          response: { query, groups: [staleGroup], tookMs: 2 },
        })}\n`,
      ),
    );
    const { result, rerender } = renderHook(
      ({ enabled }) => useUniversalSearch({ query, enabled, contextMode: "answer" }),
      { initialProps: { enabled: true } },
    );
    await startDebouncedRequest();
    await flushStream();
    expect(result.current).toMatchObject({ loading: false, groups: [staleGroup] });

    rerender({ enabled: false });
    // Let the five-minute cache entry expire, then reopen with a refetch that stalls.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1);
    });
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    rerender({ enabled: true });
    await startDebouncedRequest();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ loading: false, query, groups: [] });
    expect(result.current.error).toMatch(/timed out|took longer/i);
  });

  it("keeps useful partial groups when the streamed body stalls and does not cache the failure", async () => {
    const query = "synthetic partial timeout search";
    const stream = controlledNdjsonResponse();
    const group = searchGroup("tools", "Partial reference");
    fetchMock.mockResolvedValueOnce(stream.response);
    const { result, rerender } = renderHook(
      ({ enabled }) => useUniversalSearch({ query, enabled, contextMode: "answer" }),
      { initialProps: { enabled: true } },
    );
    await startDebouncedRequest();
    stream.write({ type: "group", query, group });
    await flushStream();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs);
    });
    expect(result.current).toMatchObject({ loading: false, groups: [group], query });
    expect(result.current.error).toMatch(/timed out|took longer/i);
    expect(stream.cancelled).toHaveBeenCalledOnce();
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    rerender({ enabled: false });
    rerender({ enabled: true });
    await startDebouncedRequest();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(true);
  });

  it("enforces the request ceiling even when partial groups continue arriving", async () => {
    const query = "synthetic active runaway search";
    const stream = controlledNdjsonResponse();
    const group = searchGroup("tools", "Live reference");
    fetchMock.mockResolvedValueOnce(stream.response);
    const { result } = renderHook(() => useUniversalSearch({ query, enabled: true, contextMode: "answer" }));
    await startDebouncedRequest();
    for (let elapsed = 0; elapsed < 42_000; elapsed += 14_000) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(14_000);
      });
      stream.write({ type: "group", query, group });
      await flushStream();
      expect(result.current.loading).toBe(true);
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs - 42_000);
    });
    expect(result.current).toMatchObject({ loading: false, groups: [group] });
    expect(result.current.error).toMatch(/timed out|took longer/i);
    expect(stream.cancelled).toHaveBeenCalledOnce();
  });

  it("commits a complete frame without waiting for EOF and clears its deadline", async () => {
    const query = "synthetic terminal frame search";
    const stream = controlledNdjsonResponse();
    const group = searchGroup("tools", "Final reference");
    fetchMock.mockResolvedValueOnce(stream.response);
    const { result } = renderHook(() => useUniversalSearch({ query, enabled: true, contextMode: "answer" }));
    await startDebouncedRequest();
    stream.write({ type: "complete", response: { query, groups: [group], tookMs: 2 } });
    await flushStream();
    expect(result.current).toMatchObject({ loading: false, groups: [group] });
    expect(stream.cancelled).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs);
    });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(result.current.error).toBeUndefined();
  });

  it("renders each ready group before committing the canonical final response", async () => {
    const query = "progressive parity query";
    const stream = controlledNdjsonResponse();
    const medicationGroup = searchGroup("medications", "Clozapine");
    const toolsGroup = searchGroup("tools", "Dose calculator");
    const final: UniversalSearchResponse = {
      query,
      groups: [toolsGroup, medicationGroup],
      tookMs: 12,
      domainOrder: ["tools", "medications"],
      contextMode: "answer",
      preferredDomains: ["tools"],
    };
    fetchMock.mockResolvedValue(stream.response);

    const { result } = renderHook(() =>
      useUniversalSearch({ query, enabled: true, contextMode: "answer", excludeDomains: ["documents"] }),
    );
    await startDebouncedRequest();

    const requestUrl = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://localhost");
    expect(requestUrl.searchParams.get("stream")).toBe("ndjson");

    stream.write({ type: "group", query, group: medicationGroup });
    await flushStream();
    expect(result.current).toMatchObject({ groups: [medicationGroup], loading: true, query });

    stream.write({ type: "group", query, group: toolsGroup });
    await flushStream();
    expect(result.current.groups).toEqual([medicationGroup, toolsGroup]);
    expect(result.current.loading).toBe(true);

    stream.write({ type: "complete", response: final });
    stream.close();
    await flushStream();
    expect(result.current).toMatchObject({
      groups: final.groups,
      loading: false,
      query,
      domainOrder: final.domainOrder,
      contextMode: final.contextMode,
      preferredDomains: final.preferredDomains,
    });
  });

  it("aborts superseded streams, ignores their partial state, and caches only completed responses", async () => {
    const firstQuery = "uncached partial query";
    const secondQuery = "completed cached query";
    const firstStream = controlledNdjsonResponse();
    const secondStream = controlledNdjsonResponse();
    const thirdStream = controlledNdjsonResponse();
    const firstGroup = searchGroup("medications", "First partial");
    const secondGroup = searchGroup("tools", "Second complete");
    const streams = [firstStream, secondStream, thirdStream];
    const requestSignals: AbortSignal[] = [];
    fetchMock.mockImplementation((_input, init) => {
      requestSignals.push(init?.signal as AbortSignal);
      return Promise.resolve(streams[requestSignals.length - 1].response);
    });

    const { result, rerender } = renderHook(
      ({ query }) => useUniversalSearch({ query, enabled: true, contextMode: "answer" }),
      { initialProps: { query: firstQuery } },
    );
    await startDebouncedRequest();
    firstStream.write({ type: "group", query: firstQuery, group: firstGroup });
    await flushStream();
    expect(result.current).toMatchObject({ groups: [firstGroup], loading: true });

    rerender({ query: secondQuery });
    await flushStream();
    expect(requestSignals[0].aborted).toBe(true);
    expect(firstStream.cancelled).toHaveBeenCalledOnce();
    expect(result.current.groups).toEqual([]);

    await startDebouncedRequest();
    const completedResponse: UniversalSearchResponse = {
      query: secondQuery,
      groups: [secondGroup],
      tookMs: 8,
      contextMode: "answer",
    };
    secondStream.write({ type: "complete", response: completedResponse });
    secondStream.close();
    await flushStream();
    expect(result.current).toMatchObject({ groups: [secondGroup], loading: false, query: secondQuery });

    // The aborted first query had only a partial group, so revisiting it must fetch again.
    rerender({ query: firstQuery });
    await startDebouncedRequest();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // The completed second query is cached; returning to it aborts the third request and needs no fourth fetch.
    rerender({ query: secondQuery });
    await flushStream();
    await startDebouncedRequest();
    expect(requestSignals[2].aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ groups: [secondGroup], loading: false, query: secondQuery });
  });
});

/**
 * An empty group is noise; an empty DEGRADED group is a false absence. The catalogue could not be
 * read, the in-bundle list holds no match for this query, and dropping the group shows a confident
 * "no matches" for a question nobody answered — the same silent-absence failure as the outage that
 * prompted all of this, one layer up.
 */
describe("useUniversalSearch too-long and failed requests (#HXC4D4)", () => {
  function render(query: string) {
    return renderHook(({ q }) => useUniversalSearch({ query: q, enabled: true, contextMode: "answer" }), {
      initialProps: { q: query },
    });
  }

  it("reports a too-long query without fetching, rather than a silent empty result", async () => {
    const { result } = render("x".repeat(201));
    await startDebouncedRequest();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ groups: [], loading: false, tooLong: true });
    expect(result.current.error).toBeUndefined();
  });

  it("still searches a query of exactly 200 characters", async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    const { result } = render("x".repeat(200));
    await startDebouncedRequest();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.tooLong).toBeFalsy();
  });

  it("reports a non-OK response as an error, and never caches it", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 503 }));
    const { result, rerender } = render("lithium");
    await startDebouncedRequest();
    await flushStream();

    expect(result.current).toMatchObject({ groups: [], loading: false });
    // Nothing retries the same query on its own, so the notice must not promise it.
    expect(result.current.error).toBe("Could not load matches from other areas. Edit the search to try again.");
    expect(result.current.tooLong).toBeFalsy();

    // Leave and come back to the same query: an error is not a cached answer, so it
    // refetches, and the old error does not stand in for the new request meanwhile.
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    rerender({ q: "lithium carbonate" });
    await startDebouncedRequest();
    rerender({ q: "lithium" });
    expect(result.current.error).toBeUndefined();
    expect(result.current.loading).toBe(true);
    await startDebouncedRequest();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reports a network failure as an error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { result } = render("lithium");
    await startDebouncedRequest();
    await flushStream();

    expect(result.current.error).toBeTruthy();
    expect(result.current.loading).toBe(false);
  });

  it("stays silent when a superseded request is aborted", async () => {
    fetchMock.mockImplementation((_url, init) => {
      const signal = (init as RequestInit | undefined)?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    });
    const { result, rerender } = render("lithium");
    await startDebouncedRequest();
    rerender({ q: "lithium toxicity" });
    await flushStream();

    expect(result.current.error).toBeUndefined();
    expect(result.current.loading).toBe(true);
  });
});

describe("groupIsWorthShowing", () => {
  const group = (overrides: Partial<UniversalSearchGroup> = {}): UniversalSearchGroup => ({
    kind: "forms",
    total: 1,
    items: [{ id: "a", kind: "forms", title: "A form", href: "/forms/a", score: 1 }],
    latencyMs: 12,
    ...overrides,
  });

  it("shows a group that has results", () => {
    expect(groupIsWorthShowing(group())).toBe(true);
  });

  it("hides an ordinary empty group", () => {
    expect(groupIsWorthShowing(group({ items: [], total: 0 }))).toBe(false);
  });

  it("keeps an empty group that was served from seeds", () => {
    expect(groupIsWorthShowing(group({ items: [], total: 0, degraded: true }))).toBe(true);
  });

  it("still hides an errored group, degraded or not", () => {
    expect(groupIsWorthShowing(group({ items: [], total: 0, error: true }))).toBe(false);
    expect(groupIsWorthShowing(group({ items: [], total: 0, error: true, degraded: true }))).toBe(false);
  });
});

describe("useUniversalSearch patient-detail screening (design audit D-03)", () => {
  it("fetches no suggestions for text shaped like a labelled date of birth", async () => {
    const { result } = renderHook(() =>
      useUniversalSearch({ query: "dob: 01/02/1960 lithium", enabled: true, contextMode: "documents" }),
    );
    await startDebouncedRequest();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ groups: [], loading: false, withheld: true });
  });

  it("fetches no suggestions for a named patient once the fuller check has loaded", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 500 }));
    const { result, rerender } = renderHook(
      ({ query }) => useUniversalSearch({ query, enabled: true, contextMode: "prescribing" }),
      { initialProps: { query: "lithium" } },
    );
    await startDebouncedRequest();
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    rerender({ query: "Mr John Citizen lithium" });
    await startDebouncedRequest();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ groups: [], loading: false, withheld: true });
  });

  it("waits for a slow check to load instead of sending a named patient", async () => {
    let finishLoad: (module: typeof import("@/lib/clinical-question-patient-check")) => void = () => {};
    setPatientCheckLoadForTests(new Promise((resolve) => (finishLoad = resolve)));
    const { result } = renderHook(() =>
      useUniversalSearch({ query: "Mr John Citizen lithium", enabled: true, contextMode: "prescribing" }),
    );
    await startDebouncedRequest();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const realCheck = await import("@/lib/clinical-question-patient-check");
    await act(async () => {
      finishLoad(realCheck);
    });
    await flushStream();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ groups: [], loading: false, withheld: true });
    setPatientCheckLoadForTests(null);
  });

  it("sends nothing when the check cannot load", async () => {
    setPatientCheckLoadForTests(Promise.resolve(null));
    const { result } = renderHook(() =>
      useUniversalSearch({ query: "lithium levels", enabled: true, contextMode: "prescribing" }),
    );
    await startDebouncedRequest();
    await flushStream();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.error).toBeTruthy();
    setPatientCheckLoadForTests(null);
  });

  it("refetches after TERMS_ACCEPTED_EVENT even when stale session metadata already matches TERMS_VERSION", async () => {
    const query = "clozapine terms retry query";
    const group = searchGroup("medications", "Clozapine");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Terms acceptance required", code: "terms_acceptance_required" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { result } = renderHook(() => useUniversalSearch({ query, enabled: true, contextMode: "answer" }));
    await startDebouncedRequest();
    await flushStream();
    expect(result.current.declarationRequired).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const stream = controlledNdjsonResponse();
    fetchMock.mockResolvedValueOnce(stream.response);
    await act(async () => {
      window.dispatchEvent(new Event(TERMS_ACCEPTED_EVENT));
    });
    await startDebouncedRequest();
    stream.write({ type: "complete", response: { query, groups: [group], tookMs: 2 } });
    await flushStream();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ loading: false, groups: [group] });
    expect(result.current.declarationRequired).toBeFalsy();
  });

  it("bounds stalled 403 JSON bodies under the request deadline instead of staying loading forever", async () => {
    const query = "stalled 403 body query";
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: () => new Promise(() => undefined),
    } as unknown as Response);
    const { result } = renderHook(() => useUniversalSearch({ query, enabled: true, contextMode: "answer" }));
    await startDebouncedRequest();
    expect(result.current.loading).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchRequestTimeoutMs);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeTruthy();
  });
});
