/** @vitest-environment jsdom */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

import { useDocumentPassageSearchEffect } from "@/components/document-viewer/use-document-passage-search";
import type { DocumentSearchResult } from "@/components/document-viewer/types";
import { TERMS_ACCEPTED_EVENT } from "@/lib/terms-acceptance";

vi.mock("@/components/clinical-dashboard/search-patient-detail-guard", () => ({
  checkSearchTextPatientDetail: vi.fn(async () => null),
  SearchHeldBack: class SearchHeldBack extends Error {},
}));

describe("useDocumentPassageSearchEffect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries document passage search after TERMS_ACCEPTED_EVENT even when auth and metadata do not change", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Terms required", code: "terms_acceptance_required" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            query: "clozapine",
            results: [
              {
                id: "chunk-1",
                page_number: 2,
                chunk_index: 0,
                section_heading: "Monitoring",
                snippet: "Weekly FBC for 18 weeks.",
                matched_terms: ["clozapine"],
                image_ids: [],
                score: 0.95,
              },
            ],
            pageHits: [2],
            hitCount: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => {
      const [searchState, setSearchState] = useState<{ query: string; results: DocumentSearchResult[] }>({
        query: "",
        results: [],
      });
      const [searching, setSearching] = useState(false);
      const [error, setError] = useState<string | null>(null);
      const [declarationRequired, setDeclarationRequired] = useState(false);

      useDocumentPassageSearchEffect({
        authorizationHeader: { Authorization: "Bearer test-token" },
        canViewSourceDocuments: true,
        clientDemoMode: false,
        clinicalToolAccess: "allowed",
        documentId: "doc-1",
        isAuthEpochCurrent: () => true,
        markSessionExpired: vi.fn(),
        originalsLocked: false,
        registerAuthRequest: () => ({ epoch: 1, release: vi.fn() }),
        sourceSearch: "clozapine",
        setDocumentSearchState: setSearchState,
        setSearchingDocument: setSearching,
        setDocumentSearchError: setError,
        setDocumentSearchDeclarationRequired: setDeclarationRequired,
      });

      return { searchState, searching, error, declarationRequired };
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.declarationRequired).toBe(true);

    await act(async () => {
      window.dispatchEvent(new Event(TERMS_ACCEPTED_EVENT));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.declarationRequired).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.searchState.results).toHaveLength(1);
  });
});
