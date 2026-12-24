import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DocumentMemoryCard } from "../src/lib/types";

// Synthetic data only. The fixture answers every search until a test breaks one, so each case
// shows what a single failed search does to the answer the reader is given.

type RpcError = { message: string; code?: string };
type Failure = RpcError | "missing" | "throws" | "malformed";

const missingFunction: RpcError = { code: "PGRST202", message: "Could not find the function in the schema cache" };
const statementTimeout: RpcError = { code: "57014", message: "canceling statement due to statement timeout" };
const databaseError: RpcError = { code: "XX000", message: "synthetic failure" };

const state = vi.hoisted(() => ({
  client: null as unknown,
  embeddingFails: false,
  generate: null as null | ((args: unknown) => unknown),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    env: {
      ...actual.env,
      OPENAI_API_KEY: "test-key",
      RAG_PROVIDER_MODE: "auto",
      RAG_PROGRAMME_MODE: "legacy",
      RAG_ANSWER_CACHE_TTL_MS: 60_000,
      RAG_SEARCH_CACHE_TTL_MS: 60_000,
      RAG_SEMANTIC_RERANK_ENABLED: false,
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => state.client }));
vi.mock("@/lib/openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/openai")>()),
  embedTextWithTelemetry: vi.fn(async () => {
    if (state.embeddingFails) throw new Error("429 rate limit");
    return { embedding: Array(1536).fill(0.01), cacheHit: false };
  }),
  generateStructuredTextResult: vi.fn(async () => {
    throw new Error("synthetic provider outage");
  }),
}));
vi.mock("@/lib/rag/rag-classifier-fallback", () => ({
  analyzeQueryWithClassifierFallback: async (_query: string, analysis: unknown) => analysis,
}));

const cache = await import("../src/lib/rag/rag-cache");
const { answerQuestionWithScope, searchChunksWithTelemetry } = await import("../src/lib/rag/rag");
const candidates = await import("../src/lib/rag/rag-candidate-sources");
const { buildGovernedAnswerClientResponse } = await import("../src/lib/answer-response");
const { projectClientAnswerPayload } = await import("../src/lib/answer-client-payload");
const { answerIsNotInSources } = await import("../src/components/clinical-dashboard/answer-copy-payload");

const query = "post traumatic stress disorder";
const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const document = {
  id: "synthetic-document",
  owner_id: null,
  status: "indexed",
  title: "Post traumatic stress disorder guideline",
  file_name: "synthetic.pdf",
  metadata: { document_status: "current", clinical_validation_status: "approved" },
};
const chunks = ["field-chunk", "unit-chunk", "memory-chunk", "vector-chunk", "table-chunk"].map((id, chunk_index) => ({
  id,
  document_id: document.id,
  owner_id: null,
  page_number: 1,
  chunk_index,
  section_heading: "Assessment",
  content: "Post traumatic stress disorder assessment and management guidance for adults.",
  image_ids: [],
  index_generation_id: null,
  documents: document,
}));
const memory: DocumentMemoryCard = {
  id: "synthetic-memory",
  document_id: document.id,
  owner_id: null,
  section_id: null,
  card_type: "section_summary",
  title: document.title,
  content: chunks[0].content,
  normalized_terms: ["post", "traumatic", "stress", "disorder"],
  page_number: 1,
  source_chunk_ids: ["memory-chunk"],
  source_image_ids: [],
  confidence: 0.99,
  metadata: {},
};
const scores = { similarity: 0.8, text_rank: 1, hybrid_score: 0.8 };
const vectorRow = {
  ...chunks[3],
  title: document.title,
  file_name: document.file_name,
  source_metadata: document.metadata,
  images: [],
  ...scores,
};

/** The rows each search returns when it works, keyed by the function name without its version. */
const healthyRows: Record<string, unknown[]> = {
  match_document_embedding_fields_hybrid: [
    { source_chunk_id: "field-chunk", field_type: "section_context", ...scores },
  ],
  match_document_index_units_hybrid: [
    {
      id: "synthetic-unit",
      document_id: document.id,
      source_chunk_id: "unit-chunk",
      source_image_id: null,
      unit_type: "clinical_fact",
      title: document.title,
      content: chunks[0].content,
      page_start: 1,
      page_end: 1,
      quality_score: 0.9,
      extraction_mode: "deterministic",
      metadata: {},
      ...scores,
    },
  ],
  match_document_memory_cards_hybrid: [{ ...memory, ...scores }],
  match_document_chunks_hybrid: [vectorRow],
  match_document_chunks: [vectorRow],
};

function fixture(
  options: {
    rpc?: Record<string, Failure>;
    tables?: Record<string, RpcError>;
    rows?: Record<string, unknown[]>;
    empty?: boolean;
  } = {},
) {
  const calls: string[] = [];
  class Query {
    private ids?: unknown[];
    private titleLookup = false;
    constructor(private table: string) {
      return new Proxy(this, {
        get: (target, key, receiver) => {
          if (key in target) return Reflect.get(target, key, receiver);
          return typeof key === "string" ? () => receiver : undefined;
        },
      });
    }
    or(filter: string) {
      if (filter.includes("title.ilike")) this.titleLookup = true;
      return this;
    }
    in(column: string, values: unknown[]) {
      if (column === "id") this.ids = values;
      return this;
    }
    maybeSingle() {
      return Promise.resolve({ data: null, error: null });
    }
    then(yes: (value: unknown) => unknown, no?: (reason: unknown) => unknown) {
      const failure = options.tables?.[this.titleLookup ? "title_lookup" : this.table];
      const rows: Array<{ id?: string }> =
        this.table === "documents"
          ? [document]
          : this.table === "document_chunks"
            ? chunks
            : this.table === "document_memory_cards" && !options.empty
              ? [memory]
              : [];
      return Promise.resolve(
        failure
          ? { data: null, error: failure }
          : { data: this.titleLookup ? [] : rows.filter((row) => !this.ids || this.ids.includes(row.id)), error: null },
      ).then(yes, no);
    }
  }
  const respond = async (name: string) => {
    calls.push(name);
    if (name === "rag_cache_scope_revision_v1") return { data: `rag-cache-scope-v1:${"a".repeat(32)}`, error: null };
    const base = name.replace(/_v[23]$/, "");
    const failure = options.rpc?.[name] ?? options.rpc?.[base];
    if (failure === "missing") return { data: null, error: missingFunction };
    if (failure === "throws") throw new TypeError("fetch failed");
    if (failure === "malformed") return { data: [{ unexpected: true }], error: null };
    if (failure) return { data: null, error: failure };
    if (name === "correct_clinical_query_terms") return { data: null, error: null };
    return { data: options.empty ? [] : (options.rows?.[base] ?? healthyRows[base] ?? []), error: null };
  };
  const rpc = (name: string) => {
    const pending = respond(name) as Promise<unknown> & { abortSignal: () => unknown };
    pending.abortSignal = () => pending;
    return pending;
  };
  return { rpc, from: (table: string) => new Query(table), calls };
}

function use(options: Parameters<typeof fixture>[0]) {
  const client = fixture(options);
  state.client = client;
  return client;
}

const search = () => searchChunksWithTelemetry({ query, skipCache: true, allowGlobalSearch: true });
const ask = (overrides: { skipCache?: boolean; query?: string } = {}) =>
  answerQuestionWithScope({ query, skipCache: true, allowGlobalSearch: true, logQuery: false, ...overrides });

/** Every search the waterfall can run, broken so that nothing at all comes back. */
const everySearchFails = Object.fromEntries(
  [
    "match_document_chunks_text",
    "match_document_embedding_fields_hybrid",
    "match_document_index_units_hybrid",
    "match_document_memory_cards_hybrid",
    "match_document_chunks_hybrid",
    "match_document_chunks",
    "correct_clinical_query_terms",
  ].map((name) => [name, statementTimeout]),
);

const absenceWording = /\bwas found\b|none found|not (?:in|covered)|don.t cover/i;

beforeEach(() => {
  state.embeddingFails = false;
  cache.invalidateRagCachesForOwner(ownerId);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network is forbidden in this synthetic test.");
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a failed search is told to the reader", () => {
  it.each([
    ["chunk text", { rpc: { match_document_chunks_text: databaseError } }],
    ["chunk text, timed out", { rpc: { match_document_chunks_text: statementTimeout } }],
    ["spelling correction", { rpc: { correct_clinical_query_terms: databaseError } }],
    ["embedding fields", { rpc: { match_document_embedding_fields_hybrid: databaseError } }],
    ["embedding fields, unusable rows", { rpc: { match_document_embedding_fields_hybrid: "malformed" } }],
    ["index units", { rpc: { match_document_index_units_hybrid: databaseError } }],
    ["index units, unusable rows", { rpc: { match_document_index_units_hybrid: "malformed" } }],
    ["memory cards", { rpc: { match_document_memory_cards_hybrid: databaseError } }],
    ["memory cards, dropped connection", { rpc: { match_document_memory_cards_hybrid: "throws" } }],
    [
      "memory cards, both routes",
      { rpc: { match_document_memory_cards_hybrid: "missing" }, tables: { document_memory_cards: databaseError } },
    ],
    ["hybrid", { rpc: { match_document_chunks_hybrid: databaseError } }],
    ["hybrid, timed out", { rpc: { match_document_chunks_hybrid: statementTimeout } }],
    [
      "hybrid and vector",
      { rpc: { match_document_chunks_hybrid: databaseError, match_document_chunks: databaseError } },
    ],
    [
      "hybrid, then a dropped vector connection",
      { rpc: { match_document_chunks_hybrid: databaseError, match_document_chunks: "throws" } },
    ],
    ["loading matched passages", { tables: { document_chunks: databaseError } }],
    ["a function with no older version left", { rpc: { match_document_embedding_fields_hybrid: "missing" } }],
  ] satisfies Array<[string, Parameters<typeof fixture>[0]]>)("%s", async (_label, options) => {
    use(options);
    const answer = await ask();
    expect(answer.retrievalIncomplete).toBe(true);
    // The searches that did work still count: the answer is qualified, not thrown away.
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer.answer).not.toMatch(/could not be checked/);

    // The JSON route, the stream and a refreshed page all go through this projection.
    const { payload } = buildGovernedAnswerClientResponse(answer);
    expect(payload).toMatchObject({ retrievalIncomplete: true });
    expect(projectClientAnswerPayload(JSON.parse(JSON.stringify(payload)))).toMatchObject({
      retrievalIncomplete: true,
    });
  });

  it("covers a query that could not be embedded, because no meaning-based search ran", async () => {
    use({});
    state.embeddingFails = true;
    expect((await ask()).retrievalIncomplete).toBe(true);
  });

  it("keeps the flag when source governance replaces the answer", () => {
    const { payload, refused } = buildGovernedAnswerClientResponse({
      answer: "Synthetic.",
      grounded: true,
      confidence: "high",
      citations: [],
      sources: [],
      relevance: { verdict: "none", isSourceBacked: false, supportReason: "" } as never,
      retrievalIncomplete: true,
    });
    expect(refused).toBe(true);
    expect(payload).toMatchObject({ retrievalIncomplete: true });
  });
});

describe("no notice when nothing was missed", () => {
  it("stays quiet when every search works", async () => {
    use({});
    const answer = await ask();
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer).not.toHaveProperty("retrievalIncomplete");
    expect(buildGovernedAnswerClientResponse(answer).payload).not.toHaveProperty("retrievalIncomplete");
  });

  it("stays quiet when a missing new function falls back to an older one that works", async () => {
    const newest = Object.keys(healthyRows).flatMap((name) => [
      [`${name}_v2`, "missing" as const],
      [`${name}_v3`, "missing" as const],
    ]);
    const client = use({
      rpc: {
        ...Object.fromEntries(newest.filter(([name]) => name !== "match_document_memory_cards_hybrid_v2")),
        match_document_chunks_text_v2: "missing",
      },
    });
    const answer = await ask();
    expect(client.calls).toContain("match_document_chunks_hybrid");
    expect(client.calls).toContain("match_document_chunks_text");
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer).not.toHaveProperty("retrievalIncomplete");
  });

  it("stays quiet when the memory functions are missing and the plain memory read works", async () => {
    use({ rpc: { match_document_memory_cards_hybrid: "missing" } });
    expect((await search()).telemetry.hybrid_rpc_errors).toBeUndefined();
  });

  it("still says nothing was found when every search ran and matched nothing", async () => {
    use({ empty: true });
    const answer = await ask();
    expect(answer.sources).toEqual([]);
    expect(answer.answer).toMatch(/was found/);
    expect(answer).not.toHaveProperty("retrievalIncomplete");
    expect(answerIsNotInSources(buildGovernedAnswerClientResponse(answer).payload as never)).toBe(true);
  });

  it("does not treat a cancelled request as a failed search", async () => {
    use({});
    const controller = new AbortController();
    controller.abort();
    await expect(
      searchChunksWithTelemetry({ query, skipCache: true, allowGlobalSearch: true, signal: controller.signal }),
    ).rejects.toThrow();
  });
});

describe("nothing usable is left", () => {
  it.each([
    ["every search failed", { rpc: everySearchFails, tables: { document_memory_cards: databaseError } }],
    [
      "one search failed and the rest matched nothing",
      { rpc: { match_document_chunks_text: databaseError }, empty: true },
    ],
    [
      "the main search failed and the rest matched nothing",
      { rpc: { match_document_chunks_hybrid: databaseError }, empty: true },
    ],
  ] satisfies Array<[string, Parameters<typeof fixture>[0]]>)(
    "%s: says it could not check",
    async (_label, options) => {
      use(options);
      const answer = await ask();
      expect(answer.answer).toMatch(/could not be checked/);
      expect(answer).toMatchObject({
        grounded: false,
        confidence: "unsupported",
        citations: [],
        sources: [],
        modelUsed: null,
        retrievalIncomplete: true,
        fallbackReasonCode: "retrieval_degraded",
      });
      const { payload } = buildGovernedAnswerClientResponse(answer);
      expect(JSON.stringify(payload)).not.toMatch(absenceWording);
      expect(answerIsNotInSources(payload as never)).toBe(false);
    },
  );

  it("keeps a wrong database key on its own loud path", async () => {
    use({
      rpc: Object.fromEntries(Object.keys(everySearchFails).map((name) => [name, { message: "Invalid API key" }])),
    });
    await expect(ask()).rejects.toThrow("Invalid API key");
  });
});

describe("a partial result is never stored", () => {
  const cachedRequest = { query, ownerId, allowGlobalSearch: false };

  it("does not replay a partial search once the failed one recovers", async () => {
    use({ rpc: { match_document_embedding_fields_hybrid: databaseError } });
    const partial = await searchChunksWithTelemetry(cachedRequest);
    expect(partial.results.length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 20));

    use({});
    const recovered = await searchChunksWithTelemetry(cachedRequest);
    expect(recovered.telemetry.search_cache_hit).toBe(false);
    expect(recovered.telemetry.hybrid_rpc_errors).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));

    // The complete result is stored, and a later failure does not disturb it.
    use({ rpc: everySearchFails });
    const replayed = await searchChunksWithTelemetry(cachedRequest);
    expect(replayed.telemetry.search_cache_hit).toBe(true);
    expect(replayed.results.map((row) => row.id)).toEqual(recovered.results.map((row) => row.id));
  });

  it("refuses to write or serve a flagged answer, and leaves a complete one alone", async () => {
    use({});
    const complete = {
      answer: "Synthetic complete answer.",
      grounded: true,
      confidence: "high" as const,
      citations: [],
      sources: [],
    };
    await cache.setCachedAnswer(cachedRequest, { ...complete, answer: "Partial.", retrievalIncomplete: true });
    expect(await cache.getCachedAnswer(cachedRequest, Date.now())).toBeNull();
    await cache.setCachedAnswer(cachedRequest, complete);
    expect((await cache.getCachedAnswer(cachedRequest, Date.now()))?.answer).toBe(complete.answer);
    await cache.setCachedAnswer(cachedRequest, { ...complete, answer: "Partial.", retrievalIncomplete: true });
    expect((await cache.getCachedAnswer(cachedRequest, Date.now()))?.answer).toBe(complete.answer);
  });

  it("is refused at the answer route's own cache decision", async () => {
    const { answerRouteResultCanBeCached } = await import("../src/lib/rag/rag-route-budget");
    expect(answerRouteResultCanBeCached({ deadlineExceeded: false }, {})).toBe(true);
    expect(answerRouteResultCanBeCached({ deadlineExceeded: false }, { retrievalIncomplete: true })).toBe(false);
  });
});

describe("searches that used to swallow their error", () => {
  const telemetry = () => ({}) as Parameters<typeof candidates.recordHybridRpcError>[0] & object;
  const lookupRow = { ...document, text_rank: 0.9 };

  it.each([
    [
      "passage lookup",
      { rpc: { match_document_lookup_chunks_text: databaseError } },
      "match_document_lookup_chunks_text",
    ],
    ["passage lookup table read", { tables: { document_chunks: databaseError } }, "document_lookup_chunks"],
    ["title lookup", { tables: { title_lookup: databaseError } }, "document_title_alias"],
  ] satisfies Array<[string, Parameters<typeof fixture>[0], string]>)(
    "document lookup: %s",
    async (_label, options, name) => {
      const recorded = telemetry();
      await candidates.searchDocumentLookupFastPath({
        supabase: fixture({ ...options, rows: { match_documents_for_query: [lookupRow] } }) as never,
        query: "patient safety plan policy",
        ownerId,
        matchCount: 8,
        telemetry: recorded,
      });
      expect(recorded.hybrid_rpc_errors).toEqual({ [name]: "XX000" });
    },
  );

  it("document lookup: a missing function with a working table read is not a failure", async () => {
    const recorded = telemetry();
    const results = await candidates.searchDocumentLookupFastPath({
      supabase: fixture({
        rpc: { match_document_lookup_chunks_text: "missing" },
        rows: { match_documents_for_query: [lookupRow] },
      }) as never,
      query: "post traumatic stress disorder guideline",
      ownerId,
      matchCount: 8,
      telemetry: recorded,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(recorded.hybrid_rpc_errors).toBeUndefined();
  });

  it("table facts: the search, and the passages behind its rows", async () => {
    const run = async (options: Parameters<typeof fixture>[0]) => {
      const recorded = telemetry();
      await candidates.searchTableFactCandidates({
        supabase: fixture({
          ...options,
          rows: { match_document_table_facts_text: [{ id: "fact", source_chunk_id: "table-chunk", text_rank: 0.9 }] },
        }) as never,
        query,
        ownerId,
        matchCount: 8,
        telemetry: recorded,
      });
      return recorded.hybrid_rpc_errors;
    };
    expect(await run({})).toBeUndefined();
    expect(await run({ rpc: { match_document_table_facts_text: databaseError } })).toEqual({
      match_document_table_facts_text: "XX000",
    });
    expect(await run({ tables: { document_chunks: databaseError } })).toEqual({ chunk_rows: "XX000" });
  });

  it("tells every search that waited on one failed shared read, not only the first", async () => {
    const shared = candidates.createChunkLoadCache();
    const supabase = fixture({ tables: { document_chunks: databaseError } }) as never;
    const matches = [{ chunkId: "field-chunk", similarity: 0.8, textRank: 1, hybridScore: 0.8, reason: "synthetic" }];
    const [first, second] = [telemetry(), telemetry()];
    await Promise.all(
      [first, second].map((recorded) =>
        candidates.loadChunksForSignalMatches({ supabase, matches, cache: shared, telemetry: recorded }),
      ),
    );
    expect(first.hybrid_rpc_errors).toEqual({ chunk_rows: "XX000" });
    expect(second.hybrid_rpc_errors).toEqual({ chunk_rows: "XX000" });
  });
});
