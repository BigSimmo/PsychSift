/**
 * Owner rule #BFCTST: a superseded source is never used as evidence. These tests drive the two
 * public answer entry points with a superseded guideline in the retrieved rows and check what the
 * reader gets back. Offline and synthetic: retrieval, Supabase and OpenAI are mocked.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SearchResult } from "../src/lib/types";

type Status = "current" | "outdated";

function row(id: string, status: Status): SearchResult {
  return {
    id: `${id}-chunk`,
    document_id: `${id}-doc`,
    title: "Clozapine Prescribing Administration Monitoring",
    file_name: `${id}.pdf`,
    page_number: 11,
    chunk_index: 0,
    section_heading: "Monitoring",
    content:
      "Withhold clozapine if the absolute neutrophil count (ANC) falls below 1.5 x10^9/L. Mandatory FBC monitoring is weekly for the first 18 weeks of clozapine treatment.",
    image_ids: [],
    images: [],
    similarity: 0.95,
    hybrid_score: 0.95,
    text_rank: 1.2,
    source_metadata: {
      source_title: "Clozapine source",
      publisher: "Local service",
      jurisdiction: "Australia/WA",
      version: "1",
      publication_date: null,
      review_date: null,
      uploaded_at: null,
      indexed_at: null,
      uploaded_by: null,
      document_status: status,
      clinical_validation_status: "approved",
      extraction_quality: "good",
    },
  } as SearchResult;
}

class EmptyQuery implements PromiseLike<{ data: unknown[]; error: null }> {
  select() {
    return this;
  }
  in() {
    return this;
  }
  eq() {
    return this;
  }
  neq() {
    return this;
  }
  order() {
    return this;
  }
  limit() {
    return this;
  }
  abortSignal() {
    return this;
  }
  then<TResult1 = { data: unknown[]; error: null }>(
    onfulfilled?: ((value: { data: unknown[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
  ): PromiseLike<TResult1> {
    return Promise.resolve({ data: [], error: null }).then(onfulfilled);
  }
}

/** Ask a question when the stored search result (which no lane re-filters) holds `rows`. */
async function answerFromCachedSearch(rows: SearchResult[]) {
  vi.stubEnv("RAG_PROVIDER_MODE", "offline");
  vi.stubEnv("RAG_ANSWER_CACHE_TTL_MS", "0");
  vi.doMock("@/lib/supabase/admin", () => ({
    createAdminClient: () => ({ rpc: vi.fn(async () => ({ data: [], error: null })), from: () => new EmptyQuery() }),
  }));
  vi.doMock("@/lib/openai", () => ({ embedTextWithTelemetry: vi.fn(), generateStructuredTextResult: vi.fn() }));
  const getCachedSearch = vi.fn(async () => ({ results: rows, telemetry: {} }));
  vi.doMock("@/lib/rag/rag-cache", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../src/lib/rag/rag-cache")>()),
    getCachedSearch,
  }));

  const { answerQuestionWithScope } = await import("../src/lib/rag/rag");
  const answer = await answerQuestionWithScope({
    query: "What ANC threshold should withhold clozapine?",
    ownerId: undefined,
    logQuery: false,
  });
  expect(getCachedSearch).toHaveBeenCalled();
  return answer;
}

afterEach(() => {
  vi.doUnmock("@/lib/supabase/admin");
  vi.doUnmock("@/lib/openai");
  vi.doUnmock("@/lib/rag/rag-cache");
  vi.resetModules();
  vi.unstubAllEnvs();
});

describe("a superseded guideline is not counted as answer evidence", () => {
  it("cites and returns only the current guideline", async () => {
    const answer = await answerFromCachedSearch([row("old", "outdated"), row("new", "current")]);

    expect(answer.citations.map((citation) => citation.chunk_id)).toContain("new-chunk");
    expect(answer.citations.map((citation) => citation.chunk_id)).not.toContain("old-chunk");
    expect(answer.sources.map((source) => source.id)).toEqual(["new-chunk"]);
  });

  it("gives an unsupported answer when the only match is superseded", async () => {
    const answer = await answerFromCachedSearch([row("old", "outdated")]);

    expect(answer.grounded).toBe(false);
    expect(answer.citations).toEqual([]);
    expect(answer.sources).toEqual([]);
  });
});
