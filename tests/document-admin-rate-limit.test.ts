import { afterEach, describe, expect, it, vi } from "vitest";

// Proves the `document_admin` bucket enforces a 429 on the authenticated admin
// write/read routes when the durable limiter reports the bucket exhausted. The
// routes pass `allowInMemoryFallbackOnUnavailable: true`, so a valid `limited: true`
// row is honoured directly (the fallback only engages when the limiter errors).

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const documentId = "11111111-1111-4111-8111-111111111111";

function rateLimitedClient() {
  return {
    from: vi.fn(() => {
      throw new Error("no table access should occur once the request is rate limited");
    }),
    rpc: vi.fn(async (name: string) => {
      if (name === "consume_api_rate_limit") {
        return {
          data: [
            {
              limited: true,
              limit_value: 60,
              remaining: 0,
              retry_after_seconds: 42,
              reset_at: new Date(Date.now() + 42_000).toISOString(),
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    }),
  };
}

function mockRuntime(client: ReturnType<typeof rateLimitedClient>) {
  vi.resetModules();
  vi.doMock("@/lib/env", () => ({
    env: {
      MAX_UPLOAD_MB: 150,
      SUPABASE_DOCUMENT_BUCKET: "clinical-documents",
      SUPABASE_IMAGE_BUCKET: "clinical-images",
      RAG_SEARCH_CACHE_TTL_MS: 0,
      RAG_SEARCH_CACHE_SIZE: 0,
      RAG_ANSWER_CACHE_TTL_MS: 0,
      RAG_ANSWER_CACHE_SIZE: 0,
      RAG_AWAIT_QUERY_LOGS: false,
      WORKER_STALE_AFTER_MINUTES: 10,
      WORKER_MAX_ATTEMPTS: 3,
    },
    isDemoMode: () => false,
    isLocalNoAuthMode: () => false,
    requireOpenAIEnv: () => undefined,
    requireServerEnv: () => undefined,
  }));
  vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
  vi.doMock("@/lib/supabase/auth", () => ({
    AuthenticationError: class AuthenticationError extends Error {},
    requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
    getOptionalAuthenticatedUser: vi.fn(async () => ({ id: userId })),
    unauthorizedResponse: () => new Response(JSON.stringify({ error: "Authentication required." }), { status: 401 }),
  }));
  vi.doMock("@/lib/rag/rag", () => ({
    invalidateRagCachesForOwner: vi.fn(),
    invalidateRagCachesForDocumentMutation: vi.fn(),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("document-admin rate limiting", () => {
  it("returns 429 + Retry-After when the admin bucket is exhausted, before any table access", async () => {
    const client = rateLimitedClient();
    mockRuntime(client);
    const { PATCH } = await import("../src/app/api/documents/[id]/table-facts/route");

    const response = await PATCH(
      new Request(`http://localhost/api/documents/${documentId}/table-facts`, {
        method: "PATCH",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ factId: documentId, reviewClass: "clinical_useful" }),
      }),
      { params: Promise.resolve({ id: documentId }) },
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(body).toMatchObject({ code: "rate_limited" });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("redacts table-derived public summary content in GET /api/documents when table facts are restricted", async () => {
    const publicDocId = "22222222-2222-4222-8222-222222222222";
    const tableImageId = "33333333-3333-4333-8333-333333333333";
    const makeBuilder = (rows: unknown[]) => {
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        in: vi.fn(() => builder),
        or: vi.fn(() => builder),
        order: vi.fn(() => builder),
        range: vi.fn(() => builder),
        then: (onFulfilled: (v: { data: unknown[]; count: number; error: null }) => unknown) =>
          Promise.resolve({ data: rows, count: rows.length, error: null }).then(onFulfilled),
      };
      return builder;
    };
    const client = {
      from: vi.fn((table: string) => {
        if (table === "documents") {
          return makeBuilder([
            {
              id: publicDocId,
              owner_id: null,
              title: "Clozapine guide",
              description: "Guide",
              file_name: "clozapine.pdf",
              file_type: "application/pdf",
              status: "indexed",
              page_count: 5,
              chunk_count: 10,
              image_count: 1,
              metadata: { public_corpus: true },
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ]);
        }
        if (table === "document_labels") return makeBuilder([]);
        if (table === "document_summaries") {
          return makeBuilder([
            {
              id: "sum-1",
              document_id: publicDocId,
              summary: "- General monitoring applies; Stop medicine when markers exceed 12.5 [2].",
              clinical_specifics: {
                overview: "- General monitoring applies; Stop medicine when markers exceed 12.5 [2].",
                actions: [
                  { text: "General monitoring applies", evidence_type: "text" },
                  { text: "Stop medicine when markers exceed 12.5", source_image_id: tableImageId },
                ],
              },
              source_image_ids: [tableImageId],
              generated_at: "2026-12-01T00:00:00Z",
              metadata: {},
            },
          ]);
        }
        if (table === "document_images") {
          return makeBuilder([
            {
              id: tableImageId,
              document_id: publicDocId,
              source_kind: "table_crop",
              image_type: "clinical_table",
              metadata: {},
            },
          ]);
        }
        return makeBuilder([]);
      }),
      rpc: vi.fn(async () => ({
        data: [{ limited: false, limit_value: 60, remaining: 59, retry_after_seconds: 60, reset_at: "" }],
        error: null,
      })),
    };
    mockRuntime(client as unknown as ReturnType<typeof rateLimitedClient>);
    vi.doMock("@/lib/clinical-access", async () => {
      const { PublicApiError } = await import("@/lib/http");
      return {
        requireHealthProfessionalDeclaration: vi.fn(async () => {
          throw new PublicApiError("Terms acceptance required.", 403, { code: "terms_acceptance_required" });
        }),
      };
    });
    const { GET } = await import("../src/app/api/documents/route");
    const response = await GET(
      new Request("http://localhost/api/documents", { headers: { authorization: "Bearer valid-token" } }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      documents: Array<{ summary: { summary: string; clinical_specifics?: { actions?: unknown[] } } | null }>;
    };
    expect(body.documents[0]?.summary?.summary).toBe("- General monitoring applies");
    expect(body.documents[0]?.summary?.clinical_specifics?.actions).toHaveLength(1);
  });
});
