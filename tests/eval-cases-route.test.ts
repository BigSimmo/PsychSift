import { afterEach, describe, expect, it, vi } from "vitest";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const documentId = "22222222-2222-4222-8222-222222222222";
const validChunkId = "11111111-1111-4111-8111-111111111111";
const unownedChunkId = "33333333-3333-4333-8333-333333333333";
const unownedDocumentId = "44444444-4444-4444-8444-444444444444";
const ownedFileName = "CG.MHSP.ClozapinePresAdminMonitor.pdf";

function request(body: unknown) {
  return new Request("http://localhost/api/eval-cases", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer valid-token" },
    body: JSON.stringify(body),
  });
}

type SelectFilters = Record<string, unknown>;

/**
 * Minimal PostgREST builder double. `maybeSingle()` answers the single-row lookups; awaiting the
 * builder itself answers the batched `.in()` lookups the ownership filter uses.
 */
function createSelectMock<T>(
  resolver: (filters: SelectFilters) => T | null,
  listResolver?: (filters: SelectFilters) => unknown[],
) {
  const filters: SelectFilters = {};
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => {
      filters[column] = value;
      return builder;
    }),
    in: vi.fn((column: string, values: unknown[]) => {
      filters[`in:${column}`] = values;
      return builder;
    }),
    is: vi.fn((column: string, value: null) => {
      filters[`is:${column}`] = value;
      return builder;
    }),
    or: vi.fn((expression: string) => {
      filters.or = expression;
      return builder;
    }),
    maybeSingle: vi.fn(async () => ({ data: resolver(filters), error: null })),
    then: (onFulfilled: (value: { data: unknown[]; error: null }) => unknown) =>
      Promise.resolve({ data: listResolver ? listResolver(filters) : [], error: null }).then(onFulfilled),
  };
  return builder;
}

function createInsertMock(
  options: {
    ownedDocumentIds?: string[];
    publicDocumentIds?: string[];
    ownedChunks?: Record<string, string>;
    documentFileNames?: Record<string, string>;
  } = {},
) {
  // Mirrors withOwnerReadScope: a row is readable when the filter admits the caller's owned rows
  // or the published public corpus (owner_id null).
  const ownerScopeAdmits = (filters: SelectFilters) =>
    filters.owner_id === userId || String(filters.or ?? "").includes(`owner_id.eq.${userId}`);
  const publicScopeAdmits = (filters: SelectFilters) => String(filters.or ?? "").includes("owner_id.is.null");
  const insert = vi.fn((payload: unknown) => ({
    select: vi.fn(() => ({
      single: vi.fn(async () => ({ data: { id: "capture-1" }, error: null })),
    })),
    payload,
  }));
  return {
    insert,
    client: {
      from: vi.fn((table: string) => {
        const ownedDocumentIds = options.ownedDocumentIds ?? [documentId];
        const publicDocumentIds = options.publicDocumentIds ?? [];
        const documentFileNames = options.documentFileNames ?? { [documentId]: ownedFileName };
        const chunkDocument = (id: string) => options.ownedChunks?.[id] ?? (id === validChunkId ? documentId : null);
        const readableDocumentIds = (filters: SelectFilters) => [
          ...(ownerScopeAdmits(filters) ? ownedDocumentIds : []),
          ...(publicScopeAdmits(filters) ? publicDocumentIds : []),
        ];
        if (table === "documents") {
          return createSelectMock(
            (filters) => {
              const id = String(filters.id ?? "");
              return readableDocumentIds(filters).includes(id) ? { id } : null;
            },
            (filters) => {
              const requestedIds = (filters["in:id"] as string[] | undefined) ?? null;
              const requestedFileNames = (filters["in:file_name"] as string[] | undefined) ?? null;
              return readableDocumentIds(filters)
                .filter((id) => (requestedIds ? requestedIds.includes(id) : true))
                .map((id) => ({ id, file_name: documentFileNames[id] ?? null }))
                .filter((row) =>
                  requestedFileNames ? row.file_name !== null && requestedFileNames.includes(row.file_name) : true,
                );
            },
          );
        }
        if (table === "document_chunks") {
          return createSelectMock(
            (filters) => {
              const id = String(filters.id ?? "");
              const chunkDocumentId = chunkDocument(id);
              return chunkDocumentId ? { id, document_id: chunkDocumentId } : null;
            },
            (filters) => {
              const requestedIds = (filters["in:id"] as string[] | undefined) ?? [];
              return requestedIds
                .map((id) => ({ id, document_id: chunkDocument(id) }))
                .filter((row) => row.document_id !== null);
            },
          );
        }
        expect(table).toBe("rag_query_misses");
        return { insert };
      }),
      // The route consults the ingestion_admin rate limiter before touching tables.
      rpc: vi.fn(async (name: string) =>
        name === "consume_api_rate_limit" || name === "consume_api_subject_rate_limit"
          ? {
              data: [
                {
                  limited: false,
                  limit_value: 60,
                  remaining: 59,
                  retry_after_seconds: 60,
                  reset_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
              error: null,
            }
          : { data: [], error: null },
      ),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

function mockEnv(overrides: Record<string, unknown> = {}) {
  return {
    isDemoMode: () => false,
    env: { RAG_PERSIST_RAW_QUERY_TEXT: false, RAG_PERSIST_ANSWER_TEXT: false, ...overrides },
  };
}

describe("/api/eval-cases", () => {
  it("does not accept a feedback triage nomination as a captured reproducible question", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    const { POST } = await import("../src/app/api/eval-cases/route");
    const response = await POST(
      request({
        interactionId: validChunkId,
        category: "numeric_error",
        requiresDeidentificationReview: true,
        mayAutoPromote: false,
      }),
    );
    expect(response.status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });

  it("requires administrator authentication for the separate human capture path", async () => {
    const { client, insert } = createInsertMock();
    class AuthenticationError extends Error {}
    const requireAuthenticatedUser = vi.fn(async () => {
      throw new AuthenticationError();
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError,
      requireAuthenticatedUser,
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");
    const response = await POST(
      request({ query: "A reviewed, de-identified reproduction", feedbackType: "numeric_error" }),
    );
    expect(response.status).toBe(401);
    expect(requireAuthenticatedUser).toHaveBeenCalledWith(expect.any(Request), client, { administrator: true });
    expect(insert).not.toHaveBeenCalled();
  });

  it("captures a good answer as a promoted eval case and filters malformed chunk ids", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What monitoring is needed for clozapine?",
        rating: "good",
        answer: "Monitor FBC.",
        queryMode: "auto",
        queryClass: "table_threshold",
        sourceChunkIds: [validChunkId, "search-cache-row"],
        citedChunkIds: ["not-a-uuid", validChunkId],
        sourceFiles: ["CG.MHSP.ClozapinePresAdminMonitor.pdf", "CG.MHSP.ClozapinePresAdminMonitor.pdf"],
        expectedDocumentId: documentId,
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({
      owner_id: userId,
      query_class: "table_threshold",
      miss_reason: "answer_good_eval",
      top_files: ["CG.MHSP.ClozapinePresAdminMonitor.pdf"],
      top_chunk_ids: [validChunkId],
      cited_chunk_ids: [validChunkId],
      expected_document_id: documentId,
      expected_chunk_id: validChunkId,
      candidate_aliases: [],
      promoted_eval_case: true,
    });
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.normalized_query).toBe(payload.query);
    expect(String(payload.query)).not.toContain("clozapine");
    expect(payload.metadata).toMatchObject({
      interaction: "answer_eval_capture",
      rating: "good",
      query_class: "table_threshold",
      source_chunk_ids_rejected: 1,
      cited_chunk_ids_rejected: 1,
      answer: null,
      raw_query_retained: false,
    });
    expect(typeof (payload.metadata as Record<string, unknown>).query_hash).toBe("string");
  });

  it("does not persist PHI-capable query text when capturing an eval case", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");
    const phiQuery = "Patient Jane Citizen MRN 123456 born 01/02/1970 missed clozapine dose";

    const response = await POST(
      request({
        query: phiQuery,
        rating: "needs_fixing",
        answer: "Check local protocol.",
        queryMode: "auto",
        sourceChunkIds: [validChunkId],
        citedChunkIds: [],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(201);
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.normalized_query).toBe(payload.query);
    expect(payload.candidate_aliases).toEqual([]);
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("123456");
    expect(serialized).not.toContain("01/02/1970");
    expect(serialized).not.toContain("clozapine");
  });

  it("retains raw query and answer when both retention flags are enabled", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv({ RAG_PERSIST_RAW_QUERY_TEXT: true, RAG_PERSIST_ANSWER_TEXT: true }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What monitoring is needed for clozapine?",
        rating: "good",
        answer: "Monitor FBC.",
        queryMode: "auto",
        queryClass: "table_threshold",
        sourceChunkIds: [],
        citedChunkIds: [],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({ query: "What monitoring is needed for clozapine?" });
    expect(payload.metadata).toMatchObject({
      answer: "Monitor FBC.",
      raw_query_retained: true,
      answer_retained: true,
    });
  });

  it("gates answer retention on RAG_PERSIST_ANSWER_TEXT independently of the raw-query flag (PIA-3)", async () => {
    const { client, insert } = createInsertMock();
    // Raw query retention on, answer retention off: the query text is kept but the
    // generated answer is still dropped — the two are decoupled.
    vi.doMock("@/lib/env", () => mockEnv({ RAG_PERSIST_RAW_QUERY_TEXT: true }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What monitoring is needed for clozapine?",
        rating: "good",
        answer: "Monitor FBC.",
        queryMode: "auto",
        queryClass: "table_threshold",
        sourceChunkIds: [],
        citedChunkIds: [],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({ query: "What monitoring is needed for clozapine?" });
    expect(payload.metadata).toMatchObject({
      answer: null,
      raw_query_retained: true,
      answer_retained: false,
    });
    expect(JSON.stringify(payload.metadata)).not.toContain("Monitor FBC.");
  });

  it("captures a needs-fixing answer without requiring expected UUID fields", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "Which table covers a missing protocol?",
        rating: "needs_fixing",
        sourceChunkIds: ["generated-row"],
        citedChunkIds: [],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({
      miss_reason: "answer_needs_fixing",
      top_chunk_ids: [],
      cited_chunk_ids: [],
      expected_chunk_id: null,
      promoted_eval_case: true,
    });
    expect(payload.metadata).toMatchObject({ rating: "needs_fixing", source_chunk_ids_rejected: 1 });
  });

  it("captures category-specific missed-answer feedback for eval promotion", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What ANC threshold should withhold clozapine?",
        feedbackType: "numeric_error",
        answer: "Withhold below 15.",
        queryMode: "dose_threshold_lookup",
        queryClass: "table_threshold",
        sourceChunkIds: [validChunkId],
        citedChunkIds: [validChunkId],
        sourceFiles: ["clozapine.pdf"],
        sourceGovernanceWarnings: ["Source is review due."],
        unverifiedNumericTokens: ["15"],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({
      miss_reason: "numeric_error",
      promoted_eval_case: true,
    });
    expect(payload.metadata).toMatchObject({
      rating: "needs_fixing",
      feedback_type: "numeric_error",
      answer: null,
      source_governance_warnings: ["Source is review due."],
      unverified_numeric_tokens: ["15"],
      raw_query_retained: false,
    });
  });

  it("drops chunk ids whose document the caller does not own, and counts them as rejected", async () => {
    const { client, insert } = createInsertMock({
      ownedChunks: { [validChunkId]: documentId, [unownedChunkId]: unownedDocumentId },
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "Which chunks were cited?",
        rating: "good",
        sourceChunkIds: [validChunkId, unownedChunkId],
        citedChunkIds: [unownedChunkId],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload.top_chunk_ids).toEqual([validChunkId]);
    expect(payload.cited_chunk_ids).toEqual([]);
    expect(payload.metadata).toMatchObject({ source_chunk_ids_rejected: 1, cited_chunk_ids_rejected: 1 });
  });

  it("drops file names that belong to no document the caller owns", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "Which files were on top?",
        rating: "good",
        sourceFiles: [ownedFileName, "someone-elses-private-guideline.pdf"],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload.top_files).toEqual([ownedFileName]);
    expect(payload.metadata).toMatchObject({ top_files_rejected: 1 });
  });

  it("keeps chunk, file and expected references from the published public corpus", async () => {
    const publicDocumentId = "55555555-5555-4555-8555-555555555555";
    const publicChunkId = "66666666-6666-4666-8666-666666666666";
    const publicFileName = "public-lithium-guideline.pdf";
    const { client, insert } = createInsertMock({
      ownedDocumentIds: [],
      publicDocumentIds: [publicDocumentId],
      ownedChunks: { [publicChunkId]: publicDocumentId, [unownedChunkId]: unownedDocumentId },
      documentFileNames: { [publicDocumentId]: publicFileName },
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "Which public source was cited?",
        rating: "needs_fixing",
        sourceChunkIds: [publicChunkId, unownedChunkId],
        citedChunkIds: [publicChunkId],
        sourceFiles: [publicFileName, "someone-elses-private-guideline.pdf"],
        expectedDocumentId: publicDocumentId,
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload).toMatchObject({
      top_chunk_ids: [publicChunkId],
      cited_chunk_ids: [publicChunkId],
      top_files: [publicFileName],
      expected_document_id: publicDocumentId,
      expected_chunk_id: publicChunkId,
    });
    expect(payload.metadata).toMatchObject({
      source_chunk_ids_rejected: 1,
      cited_chunk_ids_rejected: 0,
      top_files_rejected: 1,
    });
  });

  it("nulls unowned expected document and chunk references", async () => {
    const { client, insert } = createInsertMock({
      ownedDocumentIds: [],
      ownedChunks: { [unownedChunkId]: documentId },
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What source was expected?",
        rating: "needs_fixing",
        expectedDocumentId: documentId,
        expectedChunkId: unownedChunkId,
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(payload.expected_document_id).toBeNull();
    expect(payload.expected_chunk_id).toBeNull();
  });

  it("drops PHI/email entries from warnings and numeric tokens and marks raw_query_retained=false on patient queries even when raw retention is on", async () => {
    const { client, insert } = createInsertMock({
      ownedChunks: { [validChunkId]: documentId },
    });
    vi.doMock("@/lib/env", () => mockEnv({ RAG_PERSIST_RAW_QUERY_TEXT: true }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "Patient Jane Citizen MRN 123456 clozapine monitoring",
        rating: "needs_fixing",
        sourceGovernanceWarnings: [
          "Source is review due.",
          "2 sources marked outdated.",
          "One or more supporting sources may not be local WA/Perth guidance.",
          "0412345678 sources marked outdated.",
          "1234567890 sources marked outdated.",
          "Review due: Jane/Smith",
          "Review due: Jane.Smith.pdf",
          "Patient Jane Citizen MRN 123456 noted",
          "Contact clinician jane.citizen@example.com",
          "Li Wei",
          "my lithium level is high",
          "Review due: Li Wei",
        ],
        unverifiedNumericTokens: [
          "15",
          "100 mg",
          "5 mL/hr",
          "480ms",
          "100micrograms",
          "1:1000",
          "below:2x10^9/L",
          "15 Jane",
          "20 Jane/Smith",
          "20 Smith",
          "Jane Citizen",
          "0412 345 678",
          "1234/567",
          "1234-5678",
          "a@b.com",
        ],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(201);
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.metadata).toMatchObject({
      raw_query_retained: false,
      source_governance_warnings: [
        "Source is review due.",
        "2 sources marked outdated.",
        "One or more supporting sources may not be local WA/Perth guidance.",
      ],
      unverified_numeric_tokens: ["15", "100 mg", "5 mL/hr", "480ms", "100micrograms", "1:1000", "below:2x10^9/L"],
    });
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("Smith");
    expect(serialized).not.toContain("123456");
    expect(serialized).not.toContain("1234/567");
    expect(serialized).not.toContain("1234-5678");
    expect(serialized).not.toContain("0412345678");
    expect(serialized).not.toContain("1234567890");
    expect(serialized).not.toContain("jane.citizen@example.com");
    expect(serialized).not.toContain("0412");
  });

  it("drops patient-detail readable sourceFiles from top_files and increments top_files_rejected", async () => {
    const safeFile = "CG.MHSP.ClozapinePresAdminMonitor.pdf";
    const docId1 = "22222222-2222-4222-8222-222222222222";
    const docId2 = "55555555-5555-4555-8555-555555555555";
    const docId3 = "66666666-6666-4666-8666-666666666666";
    const docId4 = "77777777-7777-4777-8777-777777777777";
    const docId5 = "88888888-8888-4888-8888-888888888888";
    const docId6 = "99999999-9999-4999-8999-999999999999";
    const docId7 = "abababab-abab-4bab-8bab-abababababab";
    const docId8 = "bcbcbcbc-bcbc-4bcb-8bcb-bcbcbcbcbcbc";
    const docId9 = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
    const docId10 = "dededede-dede-4ded-8ded-dededededede";
    const docId11 = "efefefef-efef-4fef-8fef-efefefefefef";
    const docId12 = "f0f0f0f0-f0f0-40f0-80f0-f0f0f0f0f0f0";
    const docId13 = "12121212-1212-4212-8212-121212121212";
    const docId14 = "23232323-2323-4323-8323-232323232323";
    const badFiles = [
      "Jane.Smith.pdf",
      "Jane_Smith_UR123456.pdf",
      "Jane.SMITH.pdf",
      "SMITH_Jane.pdf",
      "Jane_SMITH.pdf",
      "Jane - Smith.pdf",
      "Jane \u2013 Smith.pdf",
      "Jane \u2014 Smith.pdf",
      "Jane . Smith.pdf",
      "Jane.sMiTh.pdf",
      "Jane . sMiTh.pdf",
      "Jane.deSilva.pdf",
      "Jane.deVries.pdf",
      "Li Wei",
      "LI-WEI",
      "li-wei",
      "lithium-for-li-wei",
      "how to stop lithium",
      "Ng Li.pdf",
      "Li Wei 2026.pdf",
      "王小明.pdf",
      "my lithium level is high",
      "Clozapine SarahJones",
      "Clozapine-JohnSmith.pdf",
      "clozapine-MichaelAnderson",
      "Lithium_12_03_1982.pdf",
      "lithium_12_03_1982",
    ];
    const { client, insert } = createInsertMock({
      ownedDocumentIds: [
        docId1,
        docId2,
        docId3,
        docId4,
        docId5,
        docId6,
        docId7,
        docId8,
        docId9,
        docId10,
        docId11,
        docId12,
        docId13,
        docId14,
        "34343434-3434-4343-8343-343434343434",
        "45454545-4545-4454-8454-454545454545",
        "56565656-5656-4565-8565-565656565656",
        "67676767-6767-4676-8676-676767676767",
        "78787878-7878-4787-8787-787878787878",
        "89898989-8989-4898-8898-898989898989",
        "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a",
        "abab1212-abab-4bab-8bab-abab12121212",
        "bcbc1212-bcbc-4bcb-8bcb-bcbc12121212",
        "cdcd1212-cdcd-4cdc-8cdc-cdcd12121212",
        "dede1212-dede-4ded-8ded-dede12121212",
        "efef1212-efef-4fef-8fef-efef12121212",
        "fefe1212-fefe-4fef-8fef-fefe12121212",
        "01011212-0101-4101-8101-010112121212",
      ],
      documentFileNames: {
        [docId1]: safeFile,
        [docId2]: badFiles[0],
        [docId3]: badFiles[1],
        [docId4]: badFiles[2],
        [docId5]: badFiles[3],
        [docId6]: badFiles[4],
        [docId7]: badFiles[5],
        [docId8]: badFiles[6],
        [docId9]: badFiles[7],
        [docId10]: badFiles[8],
        [docId11]: badFiles[9],
        [docId12]: badFiles[10],
        [docId13]: badFiles[11],
        [docId14]: badFiles[12],
        "34343434-3434-4343-8343-343434343434": badFiles[13],
        "45454545-4545-4454-8454-454545454545": badFiles[14],
        "56565656-5656-4565-8565-565656565656": badFiles[15],
        "67676767-6767-4676-8676-676767676767": badFiles[16],
        "78787878-7878-4787-8787-787878787878": badFiles[17],
        "89898989-8989-4898-8898-898989898989": badFiles[18],
        "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a": badFiles[19],
        "abab1212-abab-4bab-8bab-abab12121212": badFiles[20],
        "bcbc1212-bcbc-4bcb-8bcb-bcbc12121212": badFiles[21],
        "cdcd1212-cdcd-4cdc-8cdc-cdcd12121212": badFiles[22],
        "dede1212-dede-4ded-8ded-dede12121212": badFiles[23],
        "efef1212-efef-4fef-8fef-efef12121212": badFiles[24],
      },
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What monitoring is required for clozapine?",
        rating: "good",
        sourceFiles: [safeFile, ...badFiles.slice(0, 15)],
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(201);
    expect(payload.top_files).toEqual([safeFile]);
    expect(payload.metadata).toMatchObject({ top_files_rejected: 15 });
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("Smith");
    expect(serialized).not.toContain("SMITH");
    expect(serialized).not.toContain("123456");

    const response2 = await POST(
      request({
        query: "What monitoring is required for clozapine?",
        rating: "good",
        sourceFiles: [safeFile, ...badFiles.slice(15)],
      }),
    );
    const payload2 = insert.mock.calls[1]?.[0] as Record<string, unknown>;
    const serialized2 = JSON.stringify(payload2);

    expect(response2.status).toBe(201);
    expect(payload2.top_files).toEqual([safeFile]);
    expect(payload2.metadata).toMatchObject({ top_files_rejected: badFiles.length - 15 });
    expect(serialized2.toLowerCase()).not.toContain("li wei");
    expect(serialized2.toLowerCase()).not.toContain("li-wei");
    expect(serialized2).not.toContain("Ng Li");
    expect(serialized2).not.toContain("王小明");
    expect(serialized2).not.toContain("my lithium level is high");
  });

  it("redacts queries, candidate aliases, and feedback notes with separator-joined or short-surname patient names even when raw retention is enabled", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv({ RAG_PERSIST_RAW_QUERY_TEXT: true }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    for (const badQuery of [
      "lithium Jane/Smith",
      "Jane / Smith lithium",
      "Jane | Smith lithium",
      "lithium Jane-42-Smith",
      "lithium Jane A Smith",
      "lithium jane 42 smith",
      "LITHIUM JANE 42 SMITH",
      "lithium jane a smith",
      "lithium jane 42f smith",
      "lithium jane 42 j smith",
      "lithium Jane 42yo Smith",
      "lithium Jane 42 y/o Smith",
      "lithium Jane 42 yr old Smith",
      "lithium li wei",
      "lithium for Jane SMITH",
      "lithium for John SMITH",
      "lithium for Jane_SMITH",
      "lithium for Ng LI",
      "lithium for Ng_LI",
      "lithium for ng_LI",
      "lithium for Ng li",
      "lithium for Will Smith",
      "lithium for Will smith",
      "lithium for will Smith",
      "lithium for will smith",
      "lithium 0412/345/678",
      "lithium 1.2 review 1234-5678",
      "lithium 12|03|1982",
      "lithium Li Wei",
    ]) {
      insert.mockClear();
      const resp = await POST(
        request({
          query: badQuery,
          note: `Follow up for ${badQuery}`,
          rating: "needs_fixing",
        }),
      );
      expect(resp.status, badQuery).toBe(201);
      const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
      const serialized = JSON.stringify(payload);
      expect(payload.query, badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(payload.normalized_query, badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(payload.candidate_aliases, badQuery).toEqual([]);
      expect(payload.metadata, badQuery).toMatchObject({ raw_query_retained: false, note: null });
      expect(serialized).not.toContain("Jane");
      expect(serialized).not.toContain("Smith");
      expect(serialized).not.toContain("Li Wei");
    }

    insert.mockClear();
    const okResp = await POST(
      request({
        query: "dose of Li in CKD stage 3",
        rating: "good",
        filters: {
          topics: ["Jane Smith", "bipolar"],
          medications: ["lithium"],
          sourceStatuses: ["current"],
        },
      }),
    );
    expect(okResp.status).toBe(201);
    const okPayload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(okPayload.query).toBe("dose of Li in CKD stage 3");
    expect(okPayload.metadata).toMatchObject({
      raw_query_retained: true,
      filters: {
        topics: ["bipolar"],
        medications: ["lithium"],
        sourceStatuses: ["current"],
      },
    });
    expect(JSON.stringify(okPayload)).not.toContain("Jane Smith");
  });

  it("strips patient-identifying filter strings even when raw-query retention is disabled", async () => {
    const { client, insert } = createInsertMock();
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const resp = await POST(
      request({
        query: "lithium toxicity",
        rating: "needs_fixing",
        filters: {
          topics: [
            "Jane Smith",
            "Ng_LI",
            "ng_LI",
            "Ng li",
            "Will Smith",
            "Will smith",
            "will Smith",
            "will smith",
            "confirmed HIV in Elowen Quenby",
            "confirmed HIV in elowen quenby",
            "confirmed HIV in ELOWEN QUENBY",
            "confirmed HIV in Elowen quenby",
            "clozapine-johnsmith",
            "clozapine-johnsmith2024",
            "bipolar",
          ],
          sites: ["patient john", "FSH", "Royal Perth Hospital"],
          medications: ["lithium"],
          sourceStatuses: ["current"],
        },
      }),
    );
    expect(resp.status).toBe(201);
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.metadata).toMatchObject({
      raw_query_retained: false,
      filters: {
        topics: ["bipolar"],
        sites: ["FSH", "Royal Perth Hospital"],
        medications: ["lithium"],
        sourceStatuses: ["current"],
      },
    });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("Elowen Quenby");
    expect(serialized).not.toContain("Jane Smith");
    expect(serialized).not.toContain("Ng_LI");
    expect(serialized).not.toContain("ng_LI");
    expect(serialized).not.toContain("Ng li");
    expect(serialized).not.toContain("Will Smith");
    expect(serialized).not.toContain("Will smith");
    expect(serialized).not.toContain("will Smith");
    expect(serialized).not.toContain("will smith");
    expect(serialized).not.toContain("patient john");
  });

  it("preserves versioned readable clinical filenames like clozapine-monitoring-v2.pdf in top_files", async () => {
    const versionedDocId = "55555555-5555-4555-8555-555555555555";
    const { client, insert } = createInsertMock({
      publicDocumentIds: [versionedDocId],
      documentFileNames: { [documentId]: ownedFileName, [versionedDocId]: "clozapine-monitoring-v2.pdf" },
    });
    vi.doMock("@/lib/env", () => mockEnv());
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/eval-cases/route");

    const response = await POST(
      request({
        query: "What monitoring is needed for clozapine?",
        rating: "good",
        sourceFiles: ["clozapine-monitoring-v2.pdf"],
      }),
    );
    expect(response.status).toBe(201);
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.top_files).toEqual(["clozapine-monitoring-v2.pdf"]);
  });
});
