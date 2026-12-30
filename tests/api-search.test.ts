import { afterEach, describe, expect, it, vi } from "vitest";
import { TERMS_VERSION } from "@/lib/front-door-content";
import { TERMS_METADATA_KEY } from "@/lib/terms-acceptance";

const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const documentId = "11111111-1111-4111-8111-111111111111";
const chunkId = "22222222-2222-4222-8222-222222222222";

function createSupabaseMock() {
  const inserts: Array<{ table: string; payload: unknown }> = [];
  const from = vi.fn((table: string) => {
    const filters: Array<{ column: string; value: unknown }> = [];
    const inFilters: Array<{ column: string; values: unknown[] }> = [];
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn((column: string, value: unknown) => {
        filters.push({ column, value });
        return builder;
      }),
      is: vi.fn((column: string, value: unknown) => {
        filters.push({ column, value });
        return builder;
      }),
      in: vi.fn((column: string, values: unknown[]) => {
        inFilters.push({ column, values });
        return builder;
      }),
      order: vi.fn(() => builder),
      range: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      abortSignal: vi.fn(() => builder),
      insert: vi.fn(async (payload: unknown) => {
        inserts.push({ table, payload });
        return { data: null, error: null };
      }),
      then: (onfulfilled?: (value: { data: unknown; error: null }) => unknown) => {
        const explicitIds = inFilters.find((filter) => filter.column === "id")?.values as string[] | undefined;
        const ownerFilter = filters.find((filter) => filter.column === "owner_id");
        const data =
          table === "documents" && ownerFilter
            ? (explicitIds?.length ? explicitIds : [documentId])
                .filter((id) => ownerFilter.value !== null || id === documentId)
                .map((id) => ({
                  id,
                  metadata: {},
                  import_batch_id: null,
                }))
            : [];
        return Promise.resolve({ data, error: null }).then(onfulfilled);
      },
    };
    return builder;
  });

  return {
    from,
    inserts,
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => ({
          data: {
            user: {
              id,
              user_metadata: {
                [TERMS_METADATA_KEY]: { version: TERMS_VERSION, acceptedAt: "2026-10-26T00:00:00.000Z" },
              } as Record<string, unknown>,
            },
          },
          error: null,
        })),
      },
    },
  };
}

function sampleSearchResult() {
  return {
    id: chunkId,
    document_id: documentId,
    title: "Clozapine monitoring guideline",
    file_name: "clozapine.pdf",
    page_number: 1,
    chunk_index: 0,
    section_heading: "Monitoring",
    section_path: ["Monitoring"],
    heading_level: 1,
    parent_heading: null,
    anchor_id: null,
    content: "Clozapine monitoring source text.",
    image_ids: [],
    similarity: 0.92,
    text_rank: 0.8,
    hybrid_score: 0.93,
    rrf_score: 0.03,
    source_strength: "strong",
    source_metadata: {
      document_status: "current",
      clinical_validation_status: "unverified",
      extraction_quality: "good",
    },
    document_labels: [] as Array<{ label: string; label_type: string; document_id: string; confidence: number }>,
    images: [],
    score_explanation: { finalScore: 0.9 },
  };
}

function mockRuntime(options: { demoMode?: boolean } = {}) {
  vi.resetModules();

  class MockAuthenticationError extends Error {
    constructor() {
      super("Authentication required.");
      this.name = "AuthenticationError";
    }
  }

  const supabase = createSupabaseMock();
  const createAdminClient = vi.fn(() => supabase);
  const requireAuthenticatedUser = vi.fn(async (request: Request) => {
    const id = request.headers.get("x-test-user");
    if (!id) throw new MockAuthenticationError();
    return { id };
  });
  const getOptionalAuthenticatedUser = vi.fn(async (request: Request) => {
    const id = request.headers.get("x-test-user");
    return id ? { id } : null;
  });
  const unauthorizedResponse = vi.fn(() => Response.json({ error: "Authentication required." }, { status: 401 }));
  const searchChunksWithTelemetry = vi.fn(async () => ({
    results: [sampleSearchResult()],
    telemetry: {
      query_class: "document_lookup",
      retrieval_strategy: "hybrid",
      retrieval_plan: "document_lookup:title_label_section_then_chunks",
      retrieval_query_variant_count: 2,
      search_cache_hit: false,
      embedding_skipped: false,
      embedding_skip_reason: null,
      embedding_cache_hit: false,
      embedding_prefetched: true,
      text_fast_path_latency_ms: 0,
      text_candidate_budget: 24,
      text_candidate_count: 3,
      text_fast_path_reason: null,
      embedding_latency_ms: 0,
      vector_candidate_count: 5,
      embedding_field_count: 1,
      supabase_rpc_latency_ms: 0,
      rerank_latency_ms: 0,
      retrieval_provenance_counts: { chunk: 1, title: 1 },
      second_stage_rerank_used: true,
      second_stage_rerank_latency_ms: 2,
      visual_direct_image_count: 0,
      memory_card_count: 0,
      memory_top_score: 0,
      weighted_top_score: 0.93,
      rrf_top_score: 0.03,
    },
  }));
  const fetchRelatedDocuments = vi.fn(async () => []);

  vi.doMock("@/lib/env", () => ({
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://mock.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "mock-key",
      MAX_UPLOAD_MB: 150,
      RAG_SEARCH_CACHE_TTL_MS: 0,
      RAG_SEARCH_CACHE_SIZE: 0,
      RAG_ANSWER_CACHE_TTL_MS: 0,
      RAG_ANSWER_CACHE_SIZE: 0,
      RAG_AWAIT_QUERY_LOGS: false,
    },
    isDemoMode: () => Boolean(options.demoMode),
    isLocalNoAuthMode: () => false,
    requireOpenAIEnv: () => undefined,
    requireServerEnv: () => undefined,
  }));
  vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient }));
  vi.doMock("@/lib/supabase/auth", () => ({
    AuthenticationError: MockAuthenticationError,
    requireAuthenticatedUser,
    getOptionalAuthenticatedUser,
    unauthorizedResponse,
  }));
  vi.doMock("@/lib/api-rate-limit", () => ({
    consumeSubjectApiRateLimit: vi.fn(async () => ({
      limited: false,
      limit: 100,
      remaining: 99,
      retryAfterSeconds: 0,
      resetAt: new Date(Date.now() + 60_000).toISOString(),
    })),
    allowRateLimitInMemoryFallbackOnUnavailable: () => true,
    rateLimitJsonResponse: vi.fn(),
  }));
  vi.doMock("@/lib/demo-data", () => ({
    demoSearch: vi.fn(() => [sampleSearchResult()]),
    demoAnswer: vi.fn(),
  }));
  vi.doMock("@/lib/rag/rag", () => ({
    searchChunksWithTelemetry,
  }));

  vi.doMock("@/lib/document-enrichment", () => ({
    fetchRelatedDocuments,
    toDocumentMatch: vi.fn((document: unknown) => document),
  }));
  vi.doMock("@/lib/evidence", () => ({
    buildSmartPanel: vi.fn(() => ({})),
    buildVisualEvidence: vi.fn(() => []),
    diversifySearchResults: vi.fn((results: unknown[]) => results),
  }));
  vi.doMock("@/lib/evidence-relevance", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../src/lib/evidence-relevance")>()),
    annotateDocumentMatches: vi.fn((_query: string, documents: unknown[]) => documents),
    annotateSearchResults: vi.fn((_query: string, results: unknown[]) => results),
  }));
  vi.doMock("@/lib/universal-search", () => ({
    universalSearchDomains: ["documents", "medications", "forms", "services", "differentials", "calculators"],
    runUniversalSearch: vi.fn(async (args: { query: string; demo?: boolean }) => ({
      query: args.query,
      groups: [
        {
          kind: "medications",
          title: "Medications",
          items: [{ id: "lithium", title: "Lithium", href: "/medications/lithium" }],
          total: 1,
          latencyMs: 5,
        },
      ],
      tookMs: 6,
      domainOrder: ["medications"],
    })),
  }));

  return {
    createAdminClient,
    fetchRelatedDocuments,
    getOptionalAuthenticatedUser,
    requireAuthenticatedUser,
    searchChunksWithTelemetry,
    supabase,
  };
}

function jsonRequest(path: string, body: Record<string, unknown>, authenticated = false) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (authenticated) headers.set("x-test-user", ownerId);

  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function request(path: string, init?: RequestInit) {
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: {
      ...init?.headers,
    },
  });
}

async function payload(response: Response) {
  return (await response.json()) as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("/api/search route defensive hardening (Task #342)", () => {
  it("accepts a valid search request and returns 200 in demo mode", async () => {
    mockRuntime({ demoMode: true });
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "lithium" }));
    const body = await payload(response);

    expect(response.status).toBe(200);
    expect(body.demoMode).toBe(true);
    expect(Array.isArray(body.results)).toBe(true);
  });

  it("accepts a valid search request and returns 200 in live mode", async () => {
    mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "lithium dosage", topK: 5 }, true));
    const body = await payload(response);

    expect(response.status).toBe(200);
    expect(Array.isArray(body.results)).toBe(true);
    expect(body.results).toHaveLength(1);
  });

  it("rejects malformed JSON bodies with structured 400 JSON", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(
      request("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{ malformed json",
      }),
    );
    const body = await payload(response);

    expect(response.status).toBe(400);
    expect(body).toMatchObject({
      error: "Invalid search request.",
      code: "invalid_body",
    });
  });

  it("rejects empty or missing query parameter with 400", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const responseEmpty = await POST(jsonRequest("/api/search", { query: "   " }));
    const bodyEmpty = await payload(responseEmpty);

    expect(responseEmpty.status).toBe(400);
    expect(bodyEmpty).toMatchObject({
      error: "Invalid search request.",
      code: "invalid_body",
    });

    const responseMissing = await POST(jsonRequest("/api/search", {}));
    const bodyMissing = await payload(responseMissing);

    expect(responseMissing.status).toBe(400);
    expect(bodyMissing).toMatchObject({
      error: "Invalid search request.",
      code: "invalid_body",
    });
  });

  it("refuses search text that looks like it holds a patient detail before any retrieval (audit F-01)", async () => {
    const runtime = mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "70 year old in bed 4, haloperidol dose" }, true));
    const body = await payload(response);

    expect(response.status).toBe(400);
    expect(body.code).toBe("patient_detail_in_question");
    expect(JSON.stringify(body)).not.toContain("bed 4");
    expect(runtime.searchChunksWithTelemetry).not.toHaveBeenCalled();
  });

  it("rejects queries exceeding the 2000 character length limit with 400", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "a".repeat(2001) }));
    const body = await payload(response);

    expect(response.status).toBe(400);
    expect(body).toMatchObject({ error: "Invalid search request.", code: "invalid_body" });
  });

  it("rejects invalid topK or documentLimit with 400", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const responseTopK = await POST(jsonRequest("/api/search", { query: "lithium", topK: 50 }));
    expect(responseTopK.status).toBe(400);

    const responseDocLimit = await POST(jsonRequest("/api/search", { query: "lithium", documentLimit: 100 }));
    expect(responseDocLimit.status).toBe(400);
  });

  it("rejects non-UUID documentId with 400", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "lithium", documentId: "not-a-uuid" }));
    expect(response.status).toBe(400);
    expect(await payload(response)).toMatchObject({ error: "Invalid search request.", code: "invalid_body" });
  });

  it("rejects payloads exceeding the byte limit with 413 payload_too_large", async () => {
    mockRuntime();
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(
      request("/api/search", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "300000",
        },
        body: JSON.stringify({ query: "lithium" }),
      }),
    );
    expect(response.status).toBe(413);
    expect(await payload(response)).toMatchObject({ code: "payload_too_large" });
  });

  it("rejects GET requests with structured 405 Method Not Allowed", async () => {
    const { GET } = await import("../src/app/api/search/route");

    const response = await GET();
    const body = await payload(response);

    expect(response.status).toBe(405);
    expect(body).toMatchObject({
      code: "method_not_allowed",
    });
  });

  it("sanitizes DB 500 errors to prevent schema leaks", async () => {
    mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");
    const { searchChunksWithTelemetry } = await import("@/lib/rag/rag");
    const error = Object.assign(new Error("Database connection failed"), {
      name: "PostgresError",
      sqlState: "08006",
    });
    vi.mocked(searchChunksWithTelemetry).mockRejectedValueOnce(error);

    const response = await POST(jsonRequest("/api/search", { query: "lithium" }, true));
    const body = await payload(response);

    expect(response.status).toBe(500);
    expect(body).toMatchObject({
      error: "Search failed. Retry with a narrower question.",
      code: "internal_error",
    });
    expect(body).not.toHaveProperty("sqlState");
    expect(body).not.toHaveProperty("causeMessage");
    expect(body).not.toHaveProperty("causeName");
  });

  it("redacts and caps the failure cause message it stores in rag_queries", async () => {
    const runtime = mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");
    const { searchChunksWithTelemetry } = await import("@/lib/rag/rag");
    vi.mocked(searchChunksWithTelemetry).mockRejectedValueOnce(
      new Error(
        `fetch failed for https://mock.supabase.co/rest/v1/rpc?apikey=sb_secret_abcdef123456 ${"x".repeat(600)}`,
      ),
    );

    const response = await POST(jsonRequest("/api/search", { query: "lithium" }, true));
    expect(response.status).toBe(500);

    await vi.waitFor(() => {
      expect(runtime.supabase.inserts.some((insert) => insert.table === "rag_queries")).toBe(true);
    });
    const insert = runtime.supabase.inserts.find((entry) => entry.table === "rag_queries");
    const metadata = (insert?.payload as { metadata: Record<string, unknown> }).metadata;
    const stored = metadata.failure_cause_message as string;
    expect(stored).toContain("[url]");
    expect(stored).not.toContain("mock.supabase.co");
    expect(stored).not.toContain("sb_secret_");
    expect(stored.length).toBeLessThanOrEqual(300);
  });

  it("handles empty results with 200 OK", async () => {
    mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");
    const { searchChunksWithTelemetry } = await import("@/lib/rag/rag");
    vi.mocked(searchChunksWithTelemetry).mockResolvedValueOnce({
      results: [],
      telemetry: {} as unknown as Awaited<ReturnType<typeof searchChunksWithTelemetry>>["telemetry"],
    });

    const response = await POST(jsonRequest("/api/search", { query: "lithium" }, true));
    const body = await payload(response);

    expect(response.status).toBe(200);
    expect(body.results).toEqual([]);
  });

  it("rejects rate limited requests with 429", async () => {
    mockRuntime({ demoMode: false });
    const { POST } = await import("../src/app/api/search/route");
    const { consumeSubjectApiRateLimit, rateLimitJsonResponse } = await import("@/lib/api-rate-limit");

    vi.mocked(consumeSubjectApiRateLimit).mockResolvedValueOnce({
      limited: true,
      limit: 100,
      remaining: 0,
      retryAfterSeconds: 60,
      resetAt: new Date(Date.now() + 60_000).toISOString(),
    } as unknown as Awaited<ReturnType<typeof consumeSubjectApiRateLimit>>);
    vi.mocked(rateLimitJsonResponse).mockImplementationOnce(
      () =>
        Response.json({ error: "Rate limit exceeded" }, { status: 429 }) as unknown as ReturnType<
          typeof rateLimitJsonResponse
        >,
    );

    const response = await POST(jsonRequest("/api/search", { query: "lithium" }, true));

    expect(response.status).toBe(429);
  });

  it("filters unsafe file names and document labels from weak-search rag_query_misses telemetry", async () => {
    const { supabase, searchChunksWithTelemetry } = mockRuntime({ demoMode: false });
    const base = await searchChunksWithTelemetry();
    const baseResult = base.results[0];
    searchChunksWithTelemetry.mockResolvedValueOnce({
      results: [
        {
          ...baseResult,
          id: chunkId,
          document_id: documentId,
          similarity: 0.1,
          hybrid_score: 0.1,
          file_name: "Jane_Smith_UR123456.pdf",
          title: "Jane Smith",
          document_labels: [
            { label: "Jane Smith", label_type: "title", document_id: documentId, confidence: 0.9 },
            { label: "Clozapine Monitoring", label_type: "title", document_id: documentId, confidence: 0.9 },
          ],
          score_explanation: { ...baseResult.score_explanation, finalScore: 0.1 },
        },
        {
          ...baseResult,
          id: "33333333-3333-4333-8333-333333333333",
          document_id: "44444444-4444-4444-8444-444444444444",
          similarity: 0.1,
          hybrid_score: 0.1,
          file_name: "Clozapine guideline.pdf",
          title: "Clozapine Guideline",
          document_labels: [],
          score_explanation: { ...baseResult.score_explanation, finalScore: 0.1 },
        },
      ],
      telemetry: base.telemetry,
    });
    const { POST } = await import("../src/app/api/search/route");

    const response = await POST(jsonRequest("/api/search", { query: "clozapine monitoring" }, true));
    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const missInsert = supabase.inserts.find((entry) => entry.table === "rag_query_misses");
    expect(missInsert).toBeDefined();
    expect(missInsert?.payload).toMatchObject({
      top_files: ["Clozapine guideline.pdf"],
      candidate_labels: [
        { label: "Clozapine Monitoring", label_type: "title", document_id: documentId, confidence: 0.9 },
      ],
    });
    const serialized = JSON.stringify(missInsert?.payload);
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("123456");

    const obsInsert = supabase.inserts.find((entry) => entry.table === "rag_queries");
    expect(obsInsert).toBeDefined();
    expect(obsInsert?.payload).toMatchObject({
      metadata: {
        top_document_title: null,
        top_file_name: null,
      },
    });
    expect(JSON.stringify(obsInsert?.payload)).not.toContain("Jane");
    expect(JSON.stringify(obsInsert?.payload)).not.toContain("123456");
  });

  it("redacts case-insensitive intervening number/initial patient queries in queryTextForStorage/queryPrivacyMetadata", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true }, isDemoMode: () => false }));
    const {
      hasTelemetryPatientDetail,
      isSafeTelemetryLabel,
      normalizedQueryTextForStorage,
      queryDerivedTokensForStorage,
      queryPrivacyMetadata,
      queryTextForStorage,
    } = await import("../src/lib/query-privacy");

    for (const badQuery of [
      "lithium jane 42 smith",
      "LITHIUM JANE 42 SMITH",
      "lithium jane a smith",
      "lithium jane 42f smith",
      "lithium jane 42 j smith",
      "lithium Jane 42yo Smith",
      "lithium Jane 42 y/o Smith",
      "lithium Jane 42 yr old Smith",
      "lithium 1.2 review 1234-5678",
      "lithium li wei",
      "lithium for Jane SMITH",
      "lithium for Jane_SMITH",
      "lithium for Ng LI",
      "lithium for Ng_LI",
      "lithium for ng_LI",
      "lithium for Ng li",
      "lithium for Will Smith",
      "lithium for Will smith",
      "lithium for will Smith",
      "lithium for will smith",
    ]) {
      expect(hasTelemetryPatientDetail(badQuery), badQuery).toBe(true);
      expect(queryTextForStorage(badQuery), badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(normalizedQueryTextForStorage(badQuery), badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(queryDerivedTokensForStorage(["lithium", "jane", "smith"], badQuery), badQuery).toEqual([]);
      expect(queryPrivacyMetadata(badQuery).raw_query_retained, badQuery).toBe(false);
    }
    for (const badLabel of [
      "Lithium_123_456_7.pdf",
      "Lithium-123-456-7.pdf",
      "Lithium_123_456_78.pdf",
      "lithium-12-345-678.pdf",
      "Lithium 1.2 review 123-456-7.pdf",
    ]) {
      expect(hasTelemetryPatientDetail(badLabel), badLabel).toBe(true);
      expect(isSafeTelemetryLabel(badLabel), badLabel).toBe(false);
    }
    expect(isSafeTelemetryLabel("MP-0123-2026.pdf")).toBe(true);
    expect(hasTelemetryPatientDetail("dose of Li in CKD stage 3")).toBe(false);
    expect(queryTextForStorage("dose of Li in CKD stage 3")).toBe("dose of Li in CKD stage 3");
  });
});

describe("/api/search/universal route defensive hardening (Task #342)", () => {
  it("accepts a valid universal search query and returns 200", async () => {
    mockRuntime({ demoMode: true });
    const { GET } = await import("../src/app/api/search/universal/route");

    const response = await GET(request("/api/search/universal?q=lithium"));
    const body = await payload(response);

    expect(response.status).toBe(200);
    expect(body.query).toBe("lithium");
    expect(Array.isArray(body.groups)).toBe(true);
  });

  it("refuses a query that looks like it holds a patient detail before any search runs (audit F-01)", async () => {
    mockRuntime({ demoMode: false });
    const { GET } = await import("../src/app/api/search/universal/route");
    const { runUniversalSearch } = await import("@/lib/universal-search");

    const response = await GET(request(`/api/search/universal?q=${encodeURIComponent("bed 4 Ms Smith lithium")}`));
    const body = await payload(response);

    expect(response.status).toBe(400);
    expect(body.code).toBe("patient_detail_in_question");
    expect(JSON.stringify(body)).not.toContain("Smith");
    expect(runUniversalSearch).not.toHaveBeenCalled();
  });

  it("rejects missing or too short q parameter with structured 400 JSON", async () => {
    mockRuntime();
    const { GET } = await import("../src/app/api/search/universal/route");

    const responseMissing = await GET(request("/api/search/universal"));
    expect(responseMissing.status).toBe(400);
    expect(await payload(responseMissing)).toMatchObject({ code: "invalid_query" });

    const responseShort = await GET(request("/api/search/universal?q=a"));
    expect(responseShort.status).toBe(400);
    expect(await payload(responseShort)).toMatchObject({ code: "invalid_query" });
  });

  it("rejects queries exceeding 200 chars with structured 400 JSON", async () => {
    mockRuntime();
    const { GET } = await import("../src/app/api/search/universal/route");

    const response = await GET(request(`/api/search/universal?q=${"a".repeat(201)}`));
    expect(response.status).toBe(400);
    expect(await payload(response)).toMatchObject({ code: "invalid_query" });
  });

  it("rejects oversized domains parameter with structured 400 JSON", async () => {
    mockRuntime();
    const { GET } = await import("../src/app/api/search/universal/route");

    const response = await GET(request(`/api/search/universal?q=lithium&domains=${"a".repeat(501)}`));
    expect(response.status).toBe(400);
    expect(await payload(response)).toMatchObject({ code: "invalid_query" });
  });

  it("rejects malformed URLs gracefully with structured 400 instead of unhandled 500", async () => {
    mockRuntime();
    const { GET } = await import("../src/app/api/search/universal/route");

    const badRequest = {
      url: "://malformed-url",
      headers: new Headers(),
      signal: new AbortController().signal,
    } as unknown as Request;

    const response = await GET(badRequest);
    expect(response.status).toBe(400);
    expect(await payload(response)).toMatchObject({ code: "invalid_query" });
  });

  it("rejects POST requests on universal search with structured 405 Method Not Allowed", async () => {
    const { POST } = await import("../src/app/api/search/universal/route");

    const response = await POST();
    const body = await payload(response);

    expect(response.status).toBe(405);
    expect(body).toMatchObject({
      code: "method_not_allowed",
    });
  });

  it("allows Documents search fallback (Not now) without Terms declaration while withholding table_facts and keeping Answer gated", async () => {
    const { supabase, searchChunksWithTelemetry } = mockRuntime({ demoMode: false });
    vi.doMock("@/lib/evidence", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../src/lib/evidence")>()),
      diversifySearchResults: vi.fn((results: unknown[]) => results),
    }));
    const withTableFactResult = async () => ({
      results: [
        {
          ...sampleSearchResult(),
          content:
            "Clozapine monitoring source text.\n\n[[IMAGE_DATA_START]] Image ID: img-table-crop-1; Source kind: table_crop; Table title: Monitoring thresholds; Table text: Lithium | 1.5 mmol/L | Withhold table row; Description: Serum monitoring table [[IMAGE_DATA_END]]",
          index_unit: {
            id: "unit-table-fact-1",
            unit_type: "table_fact",
            title: "Monitoring thresholds",
            content: "Lithium | 1.5 mmol/L | Withhold dose",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.95,
            extraction_mode: "model_heavy",
            source_span: null,
            hybrid_score: 0.93,
          },
          images: [
            {
              id: "img-table-crop-1",
              page_number: 1,
              caption: "Clozapine ANC monitoring table | Withhold table row",
              image_type: "table_crop",
              searchable: true,
              clinical_relevance_score: 0.95,
              source_kind: "table_crop",
              sourceKind: "table_crop",
              clinicalUseClass: "clinical_evidence",
              tableLabel: "Table 1",
              tableTitle: "Monitoring thresholds",
              labels: ["HOLD_ROW_SENTINEL"],
              accessibleTableMarkdown: "| ANC | Action |\n| --- | --- |\n| < 1.5 | Withhold clozapine |",
              tableRows: [["< 1.5", "Withhold clozapine"]],
              tableColumns: ["ANC", "Action"],
              metadata: {
                clinical_use_class: "clinical_evidence",
                source_kind: "table_crop",
                accessible_table_markdown: "| ANC | Action |\n| --- | --- |\n| < 1.5 | Withhold clozapine |",
                table_rows: [["< 1.5", "Withhold clozapine"]],
                table_columns: ["ANC", "Action"],
              },
            },
          ],
          table_facts: [
            {
              id: "fact-gated",
              source_chunk_id: chunkId,
              source_image_id: null,
              page_number: 1,
              table_title: "Monitoring thresholds",
              row_label: "Adult",
              clinical_parameter: "ANC threshold",
              threshold_value: "< 1.5 x 10^9/L",
              action: "Withhold clozapine",
              match_reason: "table_fact",
            },
          ],
        },
      ],
      telemetry: {
        query_class: "document_lookup",
        retrieval_strategy: "hybrid",
        retrieval_plan: "document_lookup:title_label_section_then_chunks",
        retrieval_query_variant_count: 1,
        search_cache_hit: false,
        embedding_skipped: false,
        embedding_skip_reason: null,
        embedding_cache_hit: false,
        embedding_prefetched: false,
        text_fast_path_latency_ms: 0,
        text_candidate_budget: 24,
        text_candidate_count: 1,
        text_fast_path_reason: null,
        embedding_latency_ms: 0,
        vector_candidate_count: 1,
        embedding_field_count: 1,
        supabase_rpc_latency_ms: 0,
        rerank_latency_ms: 0,
        retrieval_provenance_counts: { chunk: 1 },
        second_stage_rerank_used: false,
        second_stage_rerank_latency_ms: 0,
        visual_direct_image_count: 0,
        memory_card_count: 0,
        memory_top_score: 0,
        weighted_top_score: 0.93,
        rrf_top_score: 0.03,
      },
    });
    searchChunksWithTelemetry.mockImplementation((() => withTableFactResult()) as never);
    supabase.auth.admin.getUserById.mockResolvedValue({
      data: { user: { id: ownerId, user_metadata: {} } },
      error: null,
    });
    const clinicalAccess = await import("../src/lib/clinical-access");
    clinicalAccess.resetHealthProfessionalDeclarationCache();
    const { POST } = await import("../src/app/api/search/route");

    const docsResponse = await POST(
      request("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-user": ownerId },
        body: JSON.stringify({ query: "clozapine monitoring", mode: "documents" }),
      }),
    );
    expect(docsResponse.status).toBe(200);
    const docsBody = (await payload(docsResponse)) as {
      results: Array<Record<string, unknown>>;
      visualEvidence: Array<Record<string, unknown>>;
      smartPanel: { visualEvidence?: Array<Record<string, unknown>> };
    };
    expect(docsBody.results).toHaveLength(1);
    expect(docsBody.results[0]!.table_facts).toBeUndefined();
    expect(docsBody.results[0]!.index_unit).toBeNull();
    expect(docsBody.visualEvidence).toHaveLength(1);
    expect(docsBody.visualEvidence[0]!.tableRows).toBeNull();
    expect(docsBody.visualEvidence[0]!.accessibleTableMarkdown).toBeNull();
    expect(docsBody.visualEvidence[0]!.tableTextSnippet).toBeNull();
    expect(docsBody.smartPanel.visualEvidence?.[0]?.tableRows).toBeNull();
    expect(docsBody.smartPanel.visualEvidence?.[0]?.accessibleTableMarkdown).toBeNull();
    expect(JSON.stringify(docsBody)).not.toContain("ANC threshold");
    expect(JSON.stringify(docsBody)).not.toContain("Withhold clozapine");
    expect(JSON.stringify(docsBody)).not.toContain("Withhold dose");
    expect(JSON.stringify(docsBody)).not.toContain("Withhold table row");
    expect(JSON.stringify(docsBody)).not.toContain("HOLD_ROW_SENTINEL");
    expect(JSON.stringify(docsBody)).toContain("Serum monitoring table");

    const answerResponse = await POST(
      request("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-user": ownerId },
        body: JSON.stringify({ query: "clozapine monitoring", mode: "answer" }),
      }),
    );
    expect(answerResponse.status).toBe(403);
    expect(await payload(answerResponse)).toMatchObject({ code: "terms_acceptance_required" });

    supabase.auth.admin.getUserById.mockResolvedValue({
      data: {
        user: {
          id: ownerId,
          user_metadata: {
            [TERMS_METADATA_KEY]: { version: TERMS_VERSION, acceptedAt: "2026-10-26T00:00:00.000Z" },
          },
        },
      },
      error: null,
    });
    clinicalAccess.resetHealthProfessionalDeclarationCache();
    const declaredDocsResponse = await POST(
      request("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-user": ownerId },
        body: JSON.stringify({ query: "clozapine monitoring", mode: "documents" }),
      }),
    );
    expect(declaredDocsResponse.status).toBe(200);
    const declaredBody = (await payload(declaredDocsResponse)) as {
      results: Array<{ content?: string; table_facts?: unknown[]; index_unit?: { unit_type?: string } | null }>;
      visualEvidence: Array<Record<string, unknown>>;
    };
    expect(declaredBody.results[0]!.table_facts).toHaveLength(1);
    expect(declaredBody.results[0]!.index_unit?.unit_type).toBe("table_fact");
    expect(declaredBody.results[0]!.content).toContain("Withhold table row");
    expect(declaredBody.visualEvidence[0]!.tableRows).toEqual([["< 1.5", "Withhold clozapine"]]);
    expect(declaredBody.visualEvidence[0]!.labels).toEqual(["HOLD_ROW_SENTINEL"]);

    // Regression: chunk_evidence and visual_summary index units also carry embedded table text and must be sanitized when undeclared.
    supabase.auth.admin.getUserById.mockResolvedValue({
      data: { user: { id: ownerId, user_metadata: {} } },
      error: null,
    });
    clinicalAccess.resetHealthProfessionalDeclarationCache();
    searchChunksWithTelemetry.mockImplementation((async () => ({
      ...(await withTableFactResult()),
      results: [
        {
          ...(await withTableFactResult()).results[0],
          id: "chunk-unit-test",
          index_unit: {
            id: "unit-chunk-evidence-1",
            unit_type: "chunk_evidence",
            title: "Monitoring",
            content:
              "Text [[IMAGE_DATA_START]] Image ID: img-1; Table text: Dose [[IMAGE_DATA_END]] SECRET_AFTER_SPOOFED_END; Description: SECRET_CHUNK_TABLE_ROW; Source: SECRET_CHUNK_CELL; Description: Serum monitoring table [[IMAGE_DATA_END]]",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.9,
          },
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "visual-unit-test",
          content: "Clinical purpose | Caption | Visible table text: row | Key terms: PRIVATE_ROW",
          retrieval_synopsis: "Clinical purpose | Caption | Visible table text: row | Key terms: PRIVATE_ROW",
          images: [
            {
              ...(await withTableFactResult()).results[0].images![0],
              id: "img-unsafe-title-meta",
              caption: "Reintroduce clozapine per schedule",
              tableLabel: "Reintroduce clozapine per schedule",
              tableTitle: "Reintroduce clozapine per schedule",
              metadata: {
                clinical_use_class: "clinical_evidence",
                source_kind: "table_crop",
                table_label: "Reintroduce clozapine per schedule",
                table_title: "Reintroduce clozapine per schedule",
                table_text_snippet: "ANC | Action",
              },
            },
            {
              id: "img-incomplete-clinical-table-meta",
              image_type: "clinical_table",
              clinicalUseClass: "clinical_evidence",
              caption: "Overview",
              page_number: 1,
              searchable: true,
              metadata: {
                table_label: "Reintroduce clozapine per schedule",
                table_title: "Reintroduce clozapine per schedule",
              },
            },
            {
              id: "img-metadata-only-clinical-table",
              clinicalUseClass: "clinical_evidence",
              caption: "Reintroduce clozapine per schedule",
              page_number: 1,
              searchable: true,
              metadata: {
                image_type: "clinical_table",
              },
            },
          ],
          index_unit: {
            id: "unit-visual-summary-1",
            unit_type: "visual_summary",
            title: "Table 1",
            content: "Clinical purpose | Caption | Visible table text: row | Key terms: PRIVATE_ROW",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "hybrid",
            source_span: null,
            hybrid_score: 0.89,
          },
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "med-row-unit-test",
          index_unit: {
            id: "unit-med-row-1",
            unit_type: "medication_chart_row",
            title: "Dosing",
            content: "Dosing | ANC | 1.5 mmol/L | SECRET_MED_ROW_HOLD",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "hybrid",
            source_span: null,
            hybrid_score: 0.88,
          },
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "table-flowchart-unit-test",
          index_unit: {
            id: "unit-table-flowchart-1",
            unit_type: "flowchart_step",
            title: "Treatment pathway",
            content: "Lithium | SECRET_FLOWCHART_TABLE_ROW | AM",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.87,
          },
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "visual-clinical-table-unit-test",
          images: [
            {
              id: "img-clinical-table-unit-only",
              image_type: "clinical_table",
              clinicalUseClass: "clinical_evidence",
              caption: "Overview",
              page_number: 1,
              searchable: true,
              tableTitle: "Reintroduce clozapine per schedule",
              metadata: {
                image_type: "clinical_table",
                table_title: "Reintroduce clozapine per schedule",
              },
            },
          ],
          index_unit: {
            id: "unit-clinical-table-visual-1",
            unit_type: "visual_askable_question",
            title: "Show source image for Reintroduce clozapine per schedule",
            content: "Reintroduce clozapine per schedule",
            page_start: 1,
            page_end: 1,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.89,
            metadata: {
              image_type: "clinical_table",
              table_title: "Reintroduce clozapine per schedule",
            },
          } as never,
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "mixed-page-flowchart-unit-test",
          images: [
            {
              id: "img-flowchart-page-3",
              image_type: "flowchart",
              clinicalUseClass: "clinical_evidence",
              caption: "Decision algorithm",
              page_number: 3,
              searchable: true,
              metadata: {
                image_type: "flowchart",
              },
            },
            {
              id: "img-sibling-table-page-3",
              image_type: "clinical_table",
              clinicalUseClass: "clinical_evidence",
              caption: "Monitoring thresholds",
              page_number: 3,
              searchable: true,
              tableTitle: "Clozapine monitoring table",
              metadata: {
                image_type: "clinical_table",
                table_title: "Clozapine monitoring table",
              },
            },
          ],
          index_unit: {
            id: "unit-mixed-page-flowchart-1",
            unit_type: "flowchart_step",
            source_image_id: "img-flowchart-page-3",
            title: "Decision algorithm step 1",
            content: "Assess baseline ANC before initiating clozapine",
            page_start: 3,
            page_end: 3,
            heading_path: ["Monitoring"],
            quality_score: 0.92,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.91,
            metadata: {
              image_type: "flowchart",
            },
          } as never,
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "mixed-page-threshold-table-unit-test",
          images: [
            {
              id: "img-flowchart-page-4",
              image_type: "flowchart",
              clinicalUseClass: "clinical_evidence",
              caption: "Decision algorithm",
              page_number: 4,
              searchable: true,
              metadata: {
                image_type: "flowchart",
              },
            },
            {
              id: "img-table-page-4",
              image_type: "table_crop",
              source_kind: "table_crop",
              clinicalUseClass: "clinical_evidence",
              caption: "Monitoring thresholds",
              page_number: 4,
              searchable: true,
              metadata: {
                source_kind: "table_crop",
              },
            },
          ],
          index_unit: {
            id: "unit-mixed-page-threshold-table-1",
            unit_type: "threshold",
            source_image_id: "img-table-page-4",
            title: "Monitoring",
            content: "ANC < 1.5 | Withhold",
            page_start: 4,
            page_end: 4,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.89,
          } as never,
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "mixed-source-ids-unit-test",
          images: [
            {
              id: "img-flow-mixed",
              image_type: "flowchart",
              clinicalUseClass: "clinical_evidence",
              caption: "Decision algorithm",
              page_number: 5,
              searchable: true,
              metadata: {
                image_type: "flowchart",
              },
            },
            {
              id: "img-tab-mixed",
              image_type: "table_crop",
              source_kind: "table_crop",
              clinicalUseClass: "clinical_evidence",
              caption: "Monitoring thresholds",
              page_number: 5,
              searchable: true,
              metadata: {
                source_kind: "table_crop",
              },
            },
          ],
          index_unit: {
            id: "unit-mixed-source-ids-1",
            unit_type: "clinical_fact",
            source_image_id: "img-flow-mixed",
            title: "Mixed monitoring",
            content: "ANC < 1.5 | SECRET_MIXED_SOURCE_TABLE_FACT",
            page_start: 5,
            page_end: 5,
            heading_path: ["Monitoring"],
            quality_score: 0.9,
            extraction_mode: "deterministic",
            source_span: null,
            hybrid_score: 0.89,
            metadata: {
              source_image_ids: ["img-flow-mixed", "img-tab-mixed"],
            },
          } as never,
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "standalone-markdown-grid-test",
          content:
            "Monitoring guidance.\n\n| ANC | Action |\n| --- | --- |\n| <1.0 | SECRET_MARKDOWN_STOP |\n\nFollow-up prose.",
          retrieval_synopsis:
            "Monitoring guidance.\n\n| ANC | Action |\n| --- | --- |\n| <1.0 | SECRET_MARKDOWN_STOP |",
          images: [],
          index_unit: null,
        },
        {
          ...(await withTableFactResult()).results[0],
          id: "bare-pipe-synopsis-grid-test",
          content: "Test | Action\n--- | ---\nResult | Stop SYNTHETIC_ROW",
          retrieval_synopsis: "Page: 1 | Result | Stop SYNTHETIC_ROW",
          images: [],
          index_unit: null,
        },
      ],
    })) as never);
    const extraUndeclaredResponse = await POST(
      request("/api/search", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-user": ownerId },
        body: JSON.stringify({ query: "clozapine monitoring", mode: "documents" }),
      }),
    );
    expect(extraUndeclaredResponse.status).toBe(200);
    const extraBody = (await payload(extraUndeclaredResponse)) as {
      results: Array<{ content?: string; index_unit?: { content?: string } | null }>;
      smartApiPlan?: { coreSourceLinks?: Array<{ snippet?: string }> };
    };
    const extraText = JSON.stringify(extraBody);
    expect(extraText).not.toContain("SECRET_CHUNK_TABLE_ROW");
    expect(extraText).not.toContain("SECRET_CHUNK_CELL");
    expect(extraText).not.toContain("SECRET_AFTER_SPOOFED_END");
    expect(extraText).not.toContain("PRIVATE_ROW");
    expect(extraText).not.toContain("Visible table text:");
    expect(JSON.stringify(extraBody.smartApiPlan?.coreSourceLinks ?? [])).not.toContain("PRIVATE_ROW");
    expect(extraText).not.toContain("1.5 mmol/L");
    expect(extraText).not.toContain("SECRET_MED_ROW_HOLD");
    expect(extraText).not.toContain("SECRET_FLOWCHART_TABLE_ROW");
    expect(extraText).not.toContain("Reintroduce clozapine per schedule");
    expect(extraText).not.toContain("ANC < 1.5 | Withhold");
    expect(extraText).not.toContain("SECRET_MIXED_SOURCE_TABLE_FACT");
    expect(extraText).not.toContain("SECRET_MARKDOWN_STOP");
    expect(extraText).not.toContain("SYNTHETIC_ROW");
    expect(extraBody.results[2]?.index_unit).toBeNull();
    expect(extraBody.results[3]?.index_unit).toBeNull();
    expect(extraBody.results[4]?.index_unit).toBeNull();
    expect(extraBody.results[5]?.index_unit?.content).toBe("Assess baseline ANC before initiating clozapine");
    expect(extraBody.results[6]?.index_unit).toBeNull();
    expect(extraBody.results[7]?.index_unit).toBeNull();
    expect(extraBody.results[8]?.content).toContain("Follow-up prose.");
    expect(extraText).toContain("Serum monitoring table");
  });
});
