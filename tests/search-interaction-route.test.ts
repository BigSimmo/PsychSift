import { afterEach, describe, expect, it, vi } from "vitest";

// These routes always apply the per-owner rate limiter; the route tests stub it
// open so they exercise the route logic, not the limiter.
vi.mock("@/lib/api-rate-limit", () => ({
  consumeSubjectApiRateLimit: vi.fn(async () => ({ limited: false })),
  rateLimitJsonResponse: () => Response.json({ error: "rate limited" }, { status: 429 }),
  allowRateLimitInMemoryFallbackOnUnavailable: () => false,
}));

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const documentId = "11111111-1111-4111-8111-111111111111";
const chunkId = "22222222-2222-4222-8222-222222222222";
const clozapineTitle = ` Clozapine${String.fromCharCode(7)} Monitoring `;
const otherUserTitle = `Other user${String.fromCharCode(39)}s source`;

function request(body: unknown) {
  return new Request("http://localhost/api/search/interaction", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer valid-token" },
    body: JSON.stringify(body),
  });
}

function createSelectMock<T>(resolver: (filters: Record<string, unknown>) => T | null) {
  const filters: Record<string, unknown> = {};
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => {
      filters[column] = value;
      return builder;
    }),
    maybeSingle: vi.fn(async () => ({ data: resolver(filters), error: null })),
  };
  return builder;
}

function createClient(options: { ownsDocument: boolean; ownsChunk: boolean }) {
  const insert = vi.fn(async (payload: unknown) => {
    void payload;
    return { data: null, error: null };
  });
  const client = {
    from: vi.fn((table: string) => {
      if (table === "documents") {
        return createSelectMock((filters) =>
          options.ownsDocument && filters.id === documentId && filters.owner_id === userId ? { id: documentId } : null,
        );
      }
      if (table === "document_chunks") {
        return createSelectMock((filters) =>
          options.ownsChunk && filters.id === chunkId && filters.document_id === documentId ? { id: chunkId } : null,
        );
      }
      expect(table).toBe("rag_query_misses");
      return { insert };
    }),
  };
  return { client, insert };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("/api/search/interaction", () => {
  it("T8-R6 redacts resolved context tokens in actual interaction persistence with raw retention enabled", async () => {
    const { client, insert } = createClient({ ownsDocument: true, ownsChunk: true });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({}, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");
    const response = await POST(
      request({ query: 'Follow-up to "CONTEXTCANARY lithium": what about monitoring?', documentId, chunkId }),
    );
    expect(response.status).toBe(200);
    expect(insert.mock.calls[0]?.[0]).toMatchObject({ candidate_aliases: [] });
    expect(JSON.stringify(insert.mock.calls).toLowerCase()).not.toContain("contextcanary");
    const ordinary = await POST(request({ query: "ordinary lithium monitoring", documentId, chunkId }));
    expect(ordinary.status).toBe(200);
    expect(insert.mock.calls[1]?.[0]).toMatchObject({
      query: "ordinary lithium monitoring",
      candidate_aliases: expect.arrayContaining(["lithium"]),
    });
  });
  it("returns a client error for invalid interaction payloads", async () => {
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(request({ query: "", documentId: "not-a-document-id" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "Invalid interaction request." });
  });

  it("returns the shared server-error envelope when persistence fails", async () => {
    const documentLookup = {
      select: vi.fn(() => documentLookup),
      eq: vi.fn(() => documentLookup),
      maybeSingle: vi.fn(async () => ({ data: null, error: { message: "db unavailable" } })),
    };
    const client = {
      from: vi.fn(() => documentLookup),
    };
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: "Request failed." });
  });

  it("stores owned clicked document and chunk ids with sanitized labels", async () => {
    const { client, insert } = createClient({ ownsDocument: true, ownsChunk: true });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        chunkId,
        fileName: " Clozapine\u0000 guideline.pdf ",
        title: clozapineTitle,
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      owner_id: userId,
      clicked_document_id: documentId,
      clicked_chunk_id: chunkId,
      top_files: ["Clozapine guideline.pdf"],
      top_chunk_ids: [chunkId],
      candidate_aliases: [],
    });
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.normalized_query).toBe(payload.query);
    expect(payload.candidate_labels).toEqual([
      {
        label: "Clozapine Monitoring",
        label_type: "document_type",
        document_id: documentId,
        confidence: 0.6,
      },
    ]);
  });

  it("stores cross-mode link clicks without a document id", async () => {
    const { client, insert } = createClient({ ownsDocument: false, ownsChunk: false });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine maximum dose",
        crossMode: { mode: "prescribing", slug: "clozapine", title: clozapineTitle },
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      owner_id: userId,
      clicked_document_id: null,
      clicked_chunk_id: null,
      top_files: [],
      top_chunk_ids: [],
      miss_reason: "clicked_result",
    });
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.candidate_labels).toEqual([
      {
        label: "Clozapine Monitoring",
        label_type: "cross_mode_target",
        document_id: null,
        confidence: 1,
      },
    ]);
    expect(payload.metadata).toMatchObject({
      interaction: "cross_mode_link_open",
      cross_mode_target: "prescribing",
      cross_mode_slug: "clozapine",
    });
    // Cross-mode targets are not documents; no ownership lookups should run.
    expect(client.from).toHaveBeenCalledWith("rag_query_misses");
    expect(client.from).not.toHaveBeenCalledWith("documents");
  });

  it("rejects interactions with neither a document id nor a cross-mode target", async () => {
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(request({ query: "clozapine monitoring" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "Invalid interaction request." });
  });

  it("does not persist PHI-capable query text in source-open miss telemetry", async () => {
    const { client, insert } = createClient({ ownsDocument: true, ownsChunk: true });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");
    const phiQuery = "Patient Jane Citizen MRN 123456 born 01/02/1970 missed clozapine dose";

    const response = await POST(
      request({
        query: phiQuery,
        documentId,
        chunkId,
        fileName: "Clozapine guideline.pdf",
        title: "Clozapine Monitoring",
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(200);
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.normalized_query).toBe(payload.query);
    expect(payload.candidate_aliases).toEqual([]);
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("123456");
    expect(serialized).not.toContain("01/02/1970");
  });

  it("nulls unowned clicked ids and drops caller labels from telemetry", async () => {
    const { client, insert } = createClient({ ownsDocument: false, ownsChunk: false });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        chunkId,
        fileName: "other-user.pdf",
        title: otherUserTitle,
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload.clicked_document_id).toBeNull();
    expect(payload.clicked_chunk_id).toBeNull();
    expect(payload.top_files).toEqual([]);
    expect(payload.top_chunk_ids).toEqual([]);
    expect(payload.candidate_labels).toEqual([]);
  });

  it("sets raw_query_retained=false for patient-detail queries even when raw retention is enabled", async () => {
    const { client, insert } = createClient({ ownsDocument: true, ownsChunk: true });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "Patient Jane Citizen MRN 123456 clozapine monitoring",
        documentId,
        chunkId,
        fileName: "Clozapine guideline.pdf",
        title: "Clozapine Monitoring",
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload.query).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(payload.metadata).toMatchObject({ raw_query_retained: false });
  });

  it("drops patient-like crossMode titles and redacts MRN-shaped crossMode slugs from telemetry", async () => {
    const { client, insert } = createClient({ ownsDocument: false, ownsChunk: false });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine monitoring",
        crossMode: {
          mode: "prescribing",
          slug: "MRN-123456",
          title: "Jane/Smith",
        },
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(200);
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("Smith");
    expect(serialized).not.toContain("MRN-123456");
    expect(serialized).not.toContain("123456");
  });

  it("drops patient-detail owned document fileName and title from telemetry while keeping click ids", async () => {
    const { client, insert } = createClient({ ownsDocument: true, ownsChunk: true });
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        chunkId,
        fileName: "Jane_Smith_UR123456.pdf",
        title: "Letter for Jane Smith DOB 01/02/1980",
      }),
    );
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);

    expect(response.status).toBe(200);
    expect(payload.clicked_document_id).toBe(documentId);
    expect(payload.clicked_chunk_id).toBe(chunkId);
    expect(payload.top_files).toEqual([]);
    expect(payload.candidate_labels).toEqual([]);
    expect(serialized).not.toContain("Jane");
    expect(serialized).not.toContain("Smith");
    expect(serialized).not.toContain("123456");
    expect(serialized).not.toContain("01/02/1980");

    insert.mockClear();
    const dotResponse = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        chunkId,
        fileName: "Jane.Smith.pdf",
        title: "Clozapine Monitoring",
      }),
    );
    const dotPayload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(dotResponse.status).toBe(200);
    expect(dotPayload.top_files).toEqual([]);
    expect(dotPayload.candidate_labels).toEqual([
      { label: "Clozapine Monitoring", label_type: "document_type", document_id: documentId, confidence: 0.6 },
    ]);

    for (const badFile of [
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
      "CG.Li.Wei.pdf",
      "CG.Ng.Li.pdf",
      "MHSP-Li-Wei",
      "MHSP-Li-Wei2",
      "MHSP-Li-Wei2a",
      "MHSP-01Li-Wei",
      "MHSP-Li-Williams2",
      "SOP-Li-Wei",
      "Clozapine SarahJones",
      "Clozapine-JohnSmith.pdf",
      "clozapine-johnsmith",
      "clozapine-sarahjones",
      "Clozapine-JOHNSMITH.pdf",
      "clozapine-MichaelAnderson",
      "clozapine-li-wei2",
      "clozapine-li-williams2",
      "Clozapine Li-Wei2.pdf",
      "Clozapine 2026Li-Wei.pdf",
      "Clozapine Li-Williams.pdf",
      "Clozapine Li,Wei2.pdf",
      "Clozapine Li,Wei2a.pdf",
      "Clozapine Li(Wei).pdf",
      "Clozapine Li#Wei.pdf",
      "Clozapine Li,Wei2",
      "Li Wei 2026.pdf",
      "Lithium_123_456_7.pdf",
      "Lithium-123-456-7.pdf",
      "Lithium_123_456_78.pdf",
      "lithium-12-345-678.pdf",
      "Lithium 1.2 review 123-456-7.pdf",
      "王小明.pdf",
      "my lithium level is high",
    ]) {
      insert.mockClear();
      const badResp = await POST(
        request({
          query: "clozapine monitoring",
          documentId,
          chunkId,
          fileName: badFile,
          title: "Clozapine Monitoring",
        }),
      );
      const badPayload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(badResp.status, badFile).toBe(200);
      expect(badPayload.top_files, badFile).toEqual([]);
    }

    for (const [slug, title] of [
      ["LI-WEI", "LI-WEI"],
      ["MHSP-Li-Wei", "SOP-Li-Wei"],
      ["MHSP-Li-Wei2", "clozapine-li-wei2"],
      ["MHSP-Li-Wei2a", "Clozapine Li(Wei).pdf"],
      ["MHSP-01Li-Wei", "Clozapine 2026Li-Wei.pdf"],
      ["clozapine-johnsmith", "Clozapine-JOHNSMITH.pdf"],
      ["clozapine-sarahjones", "Clozapine-JohnSmith.pdf"],
      ["MHSP-Li-Williams2", "Clozapine Li#Wei.pdf"],
      ["MHSP-Li-Williams2", "clozapine-li-williams2"],
      ["lithium-for-li-wei", "how to stop lithium"],
      ["clozapine-MichaelAnderson", "Clozapine Li,Wei2a.pdf"],
      ["clozapine-MichaelAnderson", "Clozapine SarahJones"],
    ]) {
      insert.mockClear();
      const crossResp = await POST(
        request({
          query: "lithium monitoring",
          crossMode: { mode: "prescribing", slug, title },
        }),
      );
      expect(crossResp.status, slug).toBe(200);
      const crossSerialized = JSON.stringify(insert.mock.calls[0]?.[0]);
      expect(crossSerialized.toLowerCase()).not.toContain("li-wei");
      expect(crossSerialized.toLowerCase()).not.toContain("li-williams");
      expect(crossSerialized.toLowerCase()).not.toContain("how to stop lithium");
      expect(crossSerialized.toLowerCase()).not.toContain("michaelanderson");
      expect(crossSerialized.toLowerCase()).not.toContain("sarahjones");
    }
  });

  it("prefers server-derived document labels and rejects arbitrary queryClass/document_status", async () => {
    const insert = vi.fn<(payload?: unknown) => Promise<{ data: null; error: null }>>(async () => ({
      data: null,
      error: null,
    }));
    const client = {
      from: vi.fn((table: string) => {
        if (table === "documents") {
          return createSelectMock(() => ({
            id: documentId,
            file_name: "Clozapine guideline.pdf",
            title: "Clozapine Monitoring",
          }));
        }
        if (table === "document_chunks") {
          return createSelectMock(() => ({ id: chunkId }));
        }
        return { insert };
      }),
    };
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false }, isDemoMode: () => false }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const okResp = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        chunkId,
        fileName: "my lithium level is high",
        title: "Li Wei",
        queryClass: "medication_dose_risk",
        citationTelemetry: { provenance: "exact_quote", document_status: "current" },
      }),
    );
    expect(okResp.status).toBe(200);
    const okPayload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(okPayload.top_files).toEqual(["Clozapine guideline.pdf"]);
    expect(okPayload.candidate_labels).toEqual([
      { label: "Clozapine Monitoring", label_type: "document_type", document_id: documentId, confidence: 0.6 },
    ]);

    const badClassResp = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        queryClass: "Li Wei raw query",
      }),
    );
    expect(badClassResp.status).toBe(400);

    const badStatusResp = await POST(
      request({
        query: "clozapine monitoring",
        documentId,
        citationTelemetry: { document_status: "my lithium level is high" },
      }),
    );
    expect(badStatusResp.status).toBe(400);
  });

  it("redacts separator-joined or short-surname patient names in query telemetry even when raw retention is enabled", async () => {
    const insert = vi.fn<(payload?: unknown) => Promise<{ data: null; error: null }>>(async () => ({
      data: null,
      error: null,
    }));
    const client = {
      from: vi.fn((table: string) => {
        if (table === "documents") {
          return createSelectMock(() => ({
            id: documentId,
            file_name: "Clozapine guideline.pdf",
            title: "Clozapine Monitoring",
          }));
        }
        if (table === "document_chunks") {
          return createSelectMock(() => ({ id: chunkId }));
        }
        return { insert };
      }),
    };
    vi.doMock("@/lib/env", () => ({
      isDemoMode: () => false,
      env: { RAG_PERSIST_RAW_QUERY_TEXT: true },
    }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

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
          documentId,
        }),
      );
      expect(resp.status, badQuery).toBe(200);
      const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
      const serialized = JSON.stringify(payload);
      expect(payload.query, badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(payload.normalized_query, badQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
      expect(payload.candidate_aliases, badQuery).toEqual([]);
      expect(payload.metadata, badQuery).toMatchObject({ raw_query_retained: false });
      expect(serialized).not.toContain("Jane");
      expect(serialized).not.toContain("Smith");
      expect(serialized).not.toContain("Li Wei");
    }
  });

  it("preserves canonical differential slugs and titles without redacting borderline-personality-disorder", async () => {
    const insert = vi.fn<(payload?: unknown) => Promise<{ data: null; error: null }>>(async () => ({
      data: null,
      error: null,
    }));
    const client = { from: vi.fn(() => ({ insert })) };
    vi.doMock("@/lib/env", () => ({
      isDemoMode: () => false,
      env: { RAG_PERSIST_RAW_QUERY_TEXT: false },
    }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
    vi.doMock("@/lib/supabase/auth", () => ({
      AuthenticationError: class AuthenticationError extends Error {},
      requireAuthenticatedUser: vi.fn(async () => ({ id: userId })),
      unauthorizedResponse: () => Response.json({ error: "Authentication required." }, { status: 401 }),
    }));
    const { POST } = await import("../src/app/api/search/interaction/route");

    const response = await POST(
      request({
        query: "borderline personality",
        crossMode: {
          mode: "differentials",
          slug: "borderline-personality-disorder",
          title: "Borderline personality disorder",
        },
      }),
    );
    expect(response.status).toBe(200);
    const payload = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.candidate_labels).toEqual([
      {
        label: "Borderline personality disorder",
        label_type: "cross_mode_target",
        document_id: null,
        confidence: 1,
      },
    ]);
    expect(payload.metadata).toMatchObject({
      interaction: "cross_mode_link_open",
      cross_mode_target: "differentials",
      cross_mode_slug: "borderline-personality-disorder",
    });
  });
});
