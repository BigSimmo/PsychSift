import { afterEach, describe, expect, it, vi } from "vitest";
import { safeErrorLogDetails, safeIngestionJobLog, redactCaptionIdentifiers, redactLogValue } from "../src/lib/privacy";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("privacy-safe logging helpers", () => {
  it("P08C never persists resolved context even when ordinary raw query retention is enabled", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { queryTextForStorage, normalizedQueryTextForStorage, queryPrivacyMetadata } =
      await import("../src/lib/query-privacy");
    for (const query of [
      'Follow-up to "PRIVATE_CONTEXT_CANARY": explain this',
      'Follow-up context v1: {"subject":"PRIVATE_CONTEXT_CANARY"}',
      "Follow-up context v2: PRIVATE_CONTEXT_CANARY",
    ]) {
      expect(queryTextForStorage(query)).not.toContain("PRIVATE_CONTEXT_CANARY");
      expect(normalizedQueryTextForStorage(query)).not.toContain("private_context_canary");
      expect(queryPrivacyMetadata(query).raw_query_retained).toBe(false);
    }
    expect(queryTextForStorage("ordinary authorized query")).toBe("ordinary authorized query");
  });

  it("scrubs incidental Australian Medicare numbers, phone numbers, and MRNs from stored queries", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { queryTextForStorage, scrubPotentialPhi } = await import("../src/lib/query-privacy");

    const queryWithPhi = "Patient Medicare 2123 45678 1 mobile 0412 345 678 MRN: 1234567 lithium level";
    const scrubbed = queryTextForStorage(queryWithPhi);

    expect(scrubPotentialPhi(queryWithPhi)).toBe(scrubbed);
    expect(scrubbed).not.toContain("2123 45678 1");
    expect(scrubbed).not.toContain("0412 345 678");
    expect(scrubbed).not.toContain("1234567");
    expect(scrubbed).toContain("[REDACTED_MEDICARE]");
    expect(scrubbed).toContain("[REDACTED_PHONE]");
    expect(scrubbed).toContain("[REDACTED_MRN]");
    expect(scrubbed).toContain("lithium level");
  });

  it("scrubs labelled ISO birth dates, alphanumeric MRNs and parenthesized Australian phone numbers", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { queryTextForStorage, normalizedQueryTextForStorage } = await import("../src/lib/query-privacy");
    const query = "DOB: 1980-01-02 MRN: AB123456 phone (08) 1234 5678 review dose";
    for (const stored of [queryTextForStorage(query), normalizedQueryTextForStorage(query)]) {
      expect(stored).not.toMatch(/1980-01-02|AB123456|\(08\) 1234 5678/i);
      expect(stored).toMatch(/\[REDACTED_DOB\]/i);
      expect(stored).toMatch(/\[REDACTED_MRN\]/i);
      expect(stored).toMatch(/\[REDACTED_PHONE\]/i);
      expect(stored).toContain("review dose");
    }
  });

  it("redacts grouped MRNs before storing query text, keeping the text after them", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { queryTextForStorage, normalizedQueryTextForStorage } = await import("../src/lib/query-privacy");
    for (const query of ["MRN 12 3456 lithium level", "UR: 123 456 789 lithium level"]) {
      for (const stored of [queryTextForStorage(query), normalizedQueryTextForStorage(query)]) {
        expect(stored).not.toMatch(/\d{2,}/);
        expect(stored).toMatch(/\[REDACTED_MRN\]/i);
        expect(stored).toMatch(/lithium level/i);
      }
    }
  });

  it("does not classify ordinary words after an MRN label as an identifier", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { queryTextForStorage } = await import("../src/lib/query-privacy");
    expect(queryTextForStorage("MRN pending; monitor lithium")).toBe("MRN pending; monitor lithium");
  });

  it.each(["MRN 12 3456", "MRN: 12 34 56", "UR 12 3456", "UMRN 12\t3456"])(
    "redacts the complete grouped identifier %s in both storage helpers without consuming following text",
    async (identifier) => {
      vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
      const { queryTextForStorage, normalizedQueryTextForStorage } = await import("../src/lib/query-privacy");
      const query = `Patient ${identifier} needs lithium review`;

      expect(queryTextForStorage(query)).toBe("Patient [REDACTED_MRN] needs lithium review");
      expect(normalizedQueryTextForStorage(query)).toBe("patient [redacted_mrn] needs lithium review");
    },
  );

  it("logs ingestion jobs by job id without document filenames", () => {
    const message = safeIngestionJobLog("job-123");

    expect(message).toBe("Processing ingestion job job-123");
    expect(message).not.toMatch(/pdf|docx|patient|guideline/i);
  });

  it("logs sanitized error messages without filesystem paths", () => {
    const details = safeErrorLogDetails(new Error("secret storage path /users/patient/source.pdf"));

    expect(details).toMatchObject({ name: "Error", message: "secret storage path [path]" });
    expect(JSON.stringify(details)).not.toContain("source.pdf");
  });

  it("redacts clinical search URLs used in support diagnostics", () => {
    expect(redactLogValue("https://psychiatry.tools/dsm?q=clozapine%20ANC")).toBe("[url]");
  });

  it("redacts URLs with parentheses in query parameters without leaving suffix unredacted", () => {
    expect(redactLogValue("https://psychiatry.tools/dsm?q=clozapine%20(ANC)%20Jane")).toBe("[url]");
    expect(redactLogValue("error at https://example.com/path?param=(value)&data=test")).toBe("error at [url]");
  });

  // encodeURIComponent does not escape apostrophes, so a clinical query can carry
  // one verbatim. Excluding `'` from the URL class left the rest of the query in
  // the clipboard: [url]'s%20suicidal%20thoughts.
  it("redacts a clinical URL query containing an apostrophe", () => {
    expect(redactLogValue("https://psychiatry.tools/dsm?q=patient's%20suicidal%20thoughts")).toBe("[url]");
    expect(redactLogValue("https://psychiatry.tools/dsm?q=patient's%20suicidal%20thoughts")).not.toContain("suicidal");
  });

  // Non-string fields are JSON-stringified before redaction, and compact JSON has
  // no whitespace, so a \S+ URL pattern swallowed the closing quote and every
  // field after it — one URL redacted the whole diagnostic. Stopping at the double
  // quote keeps the remaining fields readable while still consuming parentheses.
  it("redacts a URL inside serialized JSON without consuming the fields after it", () => {
    const redacted = redactLogValue('{"url":"https://psychiatry.tools/dsm?q=clozapine%20(ANC)","code":"23505"}');
    expect(redacted).toBe('{"url":"[url]","code":"23505"}');
    expect(redacted).not.toContain("clozapine");
  });

  it("keeps neighbouring diagnostic fields when a URL is followed by a quoted value", () => {
    expect(redactLogValue('at https://example.com/a?b=(c) "hint":"check the index"')).toBe(
      'at [url] "hint":"check the index"',
    );
  });

  it("redacts modern supabase keys in error messages and details", () => {
    const e1 = new Error("found key sb_secret_abcdef1234567890 and sb_publishable_123abcDEF456");
    const d1 = safeErrorLogDetails(e1);

    expect(JSON.stringify(d1)).not.toContain("sb_secret_");
    expect(JSON.stringify(d1)).not.toContain("sb_publishable_");
    expect(JSON.stringify(d1)).toContain("[secret]");

    const e2 = { message: "connection error", details: `token=${"sb_secret_live_" + "ABCD1234efgh"}` };
    const d2 = safeErrorLogDetails(e2);

    expect(JSON.stringify(d2)).not.toContain("sb_secret_live_");
    expect(JSON.stringify(d2)).toContain("[secret]");
  });

  it("summarizes HTML error responses by title", () => {
    const error = {
      message: "<!DOCTYPE html><html><head><title>supabase.co | 522: Connection timed out</title></head></html>",
    };
    const details = safeErrorLogDetails(error);

    expect(details).toMatchObject({
      name: "object",
      message: "HTML response: supabase.co | 522: Connection timed out",
    });
    expect(JSON.stringify(details)).not.toContain("<!DOCTYPE html>");
  });

  it("does not repeat custom error messages as stack lines", () => {
    const error = new Error("<!DOCTYPE html>");
    error.name = "SupabaseRecoveryError";
    error.stack = "SupabaseRecoveryError: <!DOCTYPE html>\n<!--[if lt IE 7]> html marker\n    at safe.js:1:1";

    const details = safeErrorLogDetails(error);

    expect(details).toMatchObject({ name: "SupabaseRecoveryError", message: "<!DOCTYPE html>" });
    expect(details.stack).not.toContain("<!DOCTYPE html>");
    expect(details.stack).not.toContain("<!--[if");
  });

  it("redacts identifiers in captions while preserving clinical context", () => {
    const input = "Patient Jane Citizen MRN 123456 email jane@example.com phone 0400 123 456 has lithium level note.";
    const output = redactCaptionIdentifiers(input);

    expect(output).toContain("has lithium level note.");
    expect(output).not.toContain("jane@example.com");
    expect(output).not.toContain("123456");
    expect(output).not.toContain("0400 123 456");
  });

  it("preserves clinical numeric ranges while still redacting likely phone numbers", () => {
    const input = "Lithium therapeutic range 0.6 - 1.0 mmol/L. Ward contact: +61 400 123 456.";
    const output = redactCaptionIdentifiers(input);

    expect(output).toContain("0.6 - 1.0 mmol/L");
    expect(output).not.toContain("+61 400 123 456");
    expect(output).toContain("[phone]");
  });

  it("redacts spaced/grouped labeled MRN and NHS identifiers", () => {
    const cases = [
      "Patient MRN 12 3456 had an image.",
      "Patient MRN: 12-3456 had an image.",
      "Patient NHS 123 456 7890 had an image.",
    ];

    for (const input of cases) {
      const out = redactCaptionIdentifiers(input);
      expect(out).toContain("had an image.");
      expect(out).toContain("[id]");
      // Ensure raw labeled identifiers and grouped digits are removed
      expect(out).not.toMatch(/\bMRN\b|\bNHS\b/i);
      expect(out).not.toMatch(/\d{2,}/);
    }
  });
});

describe("query privacy storage helpers", () => {
  it("drops answer text by default", async () => {
    vi.doMock("@/lib/env", () => ({
      env: { RAG_PERSIST_RAW_QUERY_TEXT: false, RAG_PERSIST_ANSWER_TEXT: false },
    }));
    const { answerTextForStorage } = await import("../src/lib/query-privacy");

    expect(answerTextForStorage("Patient-specific generated answer")).toBeNull();
  });

  it("retains answer text only when explicitly enabled", async () => {
    vi.doMock("@/lib/env", () => ({
      env: { RAG_PERSIST_RAW_QUERY_TEXT: false, RAG_PERSIST_ANSWER_TEXT: true },
    }));
    const { answerTextForStorage } = await import("../src/lib/query-privacy");

    expect(answerTextForStorage("Generated answer")).toBe("Generated answer");
  });

  it("stores only hash-derived placeholders for PHI-capable query text by default", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false } }));
    const {
      normalizedQueryTextForStorage,
      queryCacheKeyForStorage,
      queryDerivedTokensForStorage,
      queryPrivacyMetadata,
      queryTextForStorage,
    } = await import("../src/lib/query-privacy");
    const query = "Patient Jane Citizen MRN 123456 born 01/02/1970 needs clozapine monitoring";

    const storedQuery = queryTextForStorage(query);
    const storedNormalizedQuery = normalizedQueryTextForStorage(query);
    const storedCacheKey = queryCacheKeyForStorage(`query:${query}`);
    const metadata = queryPrivacyMetadata(query);

    expect(storedQuery).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(storedNormalizedQuery).toBe(storedQuery);
    expect(storedCacheKey).toMatch(/^redacted-cache:[a-f0-9]{64}$/);
    expect(queryDerivedTokensForStorage(["jane", "123456", "clozapine"])).toEqual([]);
    expect(metadata).toMatchObject({
      query_hash: storedQuery.replace("redacted-query:", ""),
      raw_query_retained: false,
    });
    for (const value of [storedQuery, storedNormalizedQuery, storedCacheKey, JSON.stringify(metadata)]) {
      expect(value).not.toContain("Jane");
      expect(value).not.toContain("123456");
      expect(value).not.toContain("01/02/1970");
      expect(value).not.toContain("clozapine");
    }
  });

  it("retains raw and normalized text only when raw retention is explicitly enabled", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const {
      normalizedQueryTextForStorage,
      queryCacheKeyForStorage,
      queryDerivedTokensForStorage,
      queryTextForStorage,
    } = await import("../src/lib/query-privacy");

    expect(queryTextForStorage("  Clozapine Monitoring  ")).toBe("  Clozapine Monitoring  ");
    expect(normalizedQueryTextForStorage("  Clozapine Monitoring  ")).toBe("clozapine monitoring");
    expect(queryCacheKeyForStorage("query:clozapine monitoring")).toBe("query:clozapine monitoring");
    expect(queryDerivedTokensForStorage(["clozapine"])).toEqual(["clozapine"]);

    // Even with raw retention enabled, cache keys and derived tokens must never retain
    // unsanitized identifiers when the original query holds an MRN/PHI token or street address.
    const mrnQuery = "MRN 1234567 lithium";
    const storedMrnCacheKey = queryCacheKeyForStorage(`query:${mrnQuery}`, mrnQuery);
    expect(storedMrnCacheKey).toMatch(/^redacted-cache:[a-f0-9]{64}$/);
    expect(storedMrnCacheKey).not.toContain("1234567");
    expect(queryDerivedTokensForStorage(["mrn", "1234567", "lithium"], mrnQuery)).toEqual([]);

    for (const addrQuery of [
      "lithium guidance for 12 blue drive waverley",
      "lithium guidance for 12 blue dr waverley",
      "lithium guidance for 12 Blue dr Waverley",
      "lithium guidance for 12 blue Dr waverley",
      "lithium guidance for 12 The Avenue waverley",
      "lithium guidance for 12 The High Street waverley",
      "lithium guidance for 12 the blue court waverley",
      "lithium guidance for 12 The Old Road waverley",
      "lithium guidance for 12 blue court waverley",
      "lithium guidance for 12 High View Court waverley",
      "lithium guidance for 12 Crown Hill Court waverley",
      "lithium guidance for 12 Golden Crown Court waverley",
      "lithium guidance for 12 Royal Crown Court waverley",
      "lithium guidance for 12 blue lane waverley",
    ]) {
      const addrKey = queryCacheKeyForStorage(`query:${addrQuery}`, addrQuery);
      expect(addrKey).toMatch(/^redacted-cache:[a-f0-9]{64}$/);
      expect(addrKey).not.toContain("waverley");
      expect(queryDerivedTokensForStorage(["lithium", "blue", "waverley"], addrQuery)).toEqual([]);
    }

    const { hasTelemetryPatientDetail, isSafeTelemetryFilterValue, queryPrivacyMetadata } =
      await import("../src/lib/query-privacy");
    for (const namedQuery of [
      "lithium for Jane A Smith",
      "lithium for John de Vries",
      "lithium for John DE VRIES",
      "lithium for John DE Vries",
      "lithium for Omar el Mansoor",
      "lithium for Omar EL Mansoor",
    ]) {
      expect(hasTelemetryPatientDetail(namedQuery)).toBe(true);
      expect(isSafeTelemetryFilterValue(namedQuery)).toBe(false);
      expect(queryPrivacyMetadata(namedQuery).raw_query_retained).toBe(false);
      expect(queryTextForStorage(namedQuery)).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    }
    for (const addrToken of [
      "21 Blue Way",
      "21-Blue-Way",
      "21 Blue Way in Perth",
      "21 Blue Gardens",
      "21 Blue Circle clozapine monitoring",
      "21 Blue Circuit clozapine monitoring",
      "21 Blue Ct clozapine monitoring",
      "21 blue CT clozapine monitoring",
      "21 Blue Pl clozapine monitoring",
      "21 Blue Cl clozapine monitoring",
      "Li Qiang clozapine monitoring",
      "LI QIANG clozapine monitoring",
      "LI, QIANG clozapine monitoring",
      "LI, KAI clozapine monitoring",
      "NG, KAI clozapine monitoring",
      "li, kai clozapine monitoring",
      "ng, kai clozapine monitoring",
    ]) {
      expect(hasTelemetryPatientDetail(addrToken)).toBe(true);
      expect(isSafeTelemetryFilterValue(addrToken)).toBe(false);
      expect(queryPrivacyMetadata(addrToken).raw_query_retained).toBe(false);
      expect(queryTextForStorage(addrToken)).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    }
    const { scrubPotentialPhi } = await import("../src/lib/query-privacy");
    expect(scrubPotentialPhi("21 Blue Pl clozapine monitoring")).not.toContain("21 Blue Pl");
    expect(scrubPotentialPhi("21 Blue Cl clozapine monitoring")).not.toContain("21 Blue Cl");
    expect(scrubPotentialPhi("21 blue CT clozapine monitoring")).not.toContain("21 blue CT");
    expect(hasTelemetryPatientDetail("500-1000 mg")).toBe(false);
    expect(isSafeTelemetryFilterValue("500-1000 mg")).toBe(true);
    expect(hasTelemetryPatientDetail("500 - 1000 mg")).toBe(false);
    expect(hasTelemetryPatientDetail("500 – 1000 mg")).toBe(false);
    expect(isSafeTelemetryFilterValue("500 - 1000 mg")).toBe(true);
    expect(isSafeTelemetryFilterValue("500 – 1000 mg")).toBe(true);
    expect(hasTelemetryPatientDetail("clozapine level 350-1000 nanograms/mL")).toBe(false);
    expect(hasTelemetryPatientDetail("serum B12 200-1000 pg/mL")).toBe(false);
    expect(isSafeTelemetryFilterValue("confirmed HIV in Elowen Quenby")).toBe(false);
    expect(isSafeTelemetryFilterValue("confirmed HIV in elowen quenby")).toBe(false);
    expect(isSafeTelemetryFilterValue("confirmed HIV in ELOWEN QUENBY")).toBe(false);
    expect(isSafeTelemetryFilterValue("confirmed HIV in Elowen quenby")).toBe(false);
    expect(isSafeTelemetryFilterValue("clozapine-johnsmith")).toBe(false);
    expect(isSafeTelemetryFilterValue("clozapine-johnsmith2024")).toBe(false);
    expect(hasTelemetryPatientDetail("clozapine-johnsmith2024")).toBe(true);
    expect(isSafeTelemetryFilterValue("confirmed HIV in high risk groups")).toBe(true);
    expect(isSafeTelemetryFilterValue("confirmed HIV in Western Australia")).toBe(true);
    expect(isSafeTelemetryFilterValue("confirmed HIV in New South Wales")).toBe(true);
    expect(isSafeTelemetryFilterValue("psychosis in Torres Strait Islanders")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in New South Wales")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in Torres Strait Islanders")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in South Korea")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in South Sudan")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in South Asia")).toBe(false);
    expect(hasTelemetryPatientDetail("what helps with auditory hallucinations?")).toBe(false);
    expect(hasTelemetryPatientDetail("what helps with binge eating?")).toBe(false);
    expect(hasTelemetryPatientDetail("what helps with skin picking?")).toBe(false);
    expect(hasTelemetryPatientDetail("what helps with restless legs syndrome?")).toBe(false);
    expect(hasTelemetryPatientDetail("what helps with teeth grinding?")).toBe(false);
    expect(hasTelemetryPatientDetail("what is the best treatment for body dysmorphia?")).toBe(false);
    expect(hasTelemetryPatientDetail("what is the best treatment for jet lag?")).toBe(false);
    expect(hasTelemetryPatientDetail("treatment for domestic violence")).toBe(false);
    expect(hasTelemetryPatientDetail("treatment for sensory overload")).toBe(false);
    expect(hasTelemetryPatientDetail("treatment for long covid")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in ethnic minorities")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in asylum seekers")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in migrant workers")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in shift workers")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in prison populations")).toBe(false);
    expect(hasTelemetryPatientDetail("What causes psychosis in temporal lobe epilepsy?")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in iron deficiency")).toBe(false);
    expect(hasTelemetryPatientDetail("psychosis in vitamin deficiency")).toBe(false);
    expect(hasTelemetryPatientDetail("depression in police officers")).toBe(false);
    expect(hasTelemetryPatientDetail("how common is anxiety in autism spectrum disorder?")).toBe(false);
    const { readFileSync } = await import("node:fs");
    const goldenQueries = JSON.parse(readFileSync("scripts/fixtures/rag-retrieval-golden.json", "utf8")) as Array<{
      query: string;
    }>;
    expect(goldenQueries.filter((entry) => hasTelemetryPatientDetail(entry.query))).toEqual([]);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Quenby")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen quenby")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Harding")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen harding")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen sterling")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen vincent")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen bryant")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Young")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen young")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen young")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen day")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen long")).toBe(true);
    expect(queryTextForStorage("confirmed HIV in elowen quenby")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen young")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen day")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen long")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("confirmed HIV in beverly bryant")).toBe(true);
    expect(hasTelemetryPatientDetail("discussed HIV with elowen vincent")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen li")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen ng")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen le")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen ho")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen ma")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen lo")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen oh")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen ha")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen mohamed")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen McDonald")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in elowen o'brien")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen O'Brien")).toBe(true);
    expect(queryTextForStorage("confirmed HIV in elowen lo")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen oh")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen ha")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen O’Brien")).toBe(true);
    expect(queryTextForStorage("confirmed HIV in elowen le")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen ho")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen ma")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen mohamed")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Li")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Ng")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Ip")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Day")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Will Bryant")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen vincent")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen bryant")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen harding")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen sterling")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen long")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen young")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen day")).toBe(true);
    expect(hasTelemetryPatientDetail("elowen o'brien")).toBe(true);
    expect(hasTelemetryPatientDetail("Elowen O'Brien")).toBe(true);
    expect(hasTelemetryPatientDetail("Will Bryant")).toBe(true);
    expect(hasTelemetryPatientDetail("Will Long has HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("Will Young has HIV")).toBe(true);
    expect(queryTextForStorage("Will Long has HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("Will Young has HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("will long has HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("will young has HIV")).toBe(true);
    expect(queryTextForStorage("will long has HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("will young has HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("will young tested positive for HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("will long tested positive for HIV")).toBe(true);
    expect(queryTextForStorage("will young tested positive for HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("will long tested positive for HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("will young recently tested positive for HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("will young HIV positive")).toBe(true);
    expect(hasTelemetryPatientDetail("will young, HIV positive")).toBe(true);
    expect(hasTelemetryPatientDetail("patient will young HIV positive")).toBe(true);
    expect(hasTelemetryPatientDetail("patient will young with HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("patient will young on clozapine")).toBe(true);
    expect(hasTelemetryPatientDetail("review will young recently tested positive for HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("will young now HIV positive")).toBe(true);
    expect(hasTelemetryPatientDetail("Will young depressed patients benefit from CBT?")).toBe(false);
    expect(hasTelemetryPatientDetail("John Cunningham has HIV")).toBe(true);
    expect(queryTextForStorage("John Cunningham has HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("John Cunningham virus")).toBe(false);
    expect(hasTelemetryPatientDetail("Does Quetiapine Help Young Adults?")).toBe(false);
    expect(hasTelemetryPatientDetail("John Cunningham signs consent for HIV testing")).toBe(true);
    expect(hasTelemetryPatientDetail("John Cunningham scales back his HIV medication")).toBe(true);
    expect(hasTelemetryPatientDetail("Jane Williams rating her depression 9 out of 10")).toBe(true);
    expect(queryTextForStorage("Jane Williams rating her depression 9 out of 10")).toMatch(
      /^redacted-query:[a-f0-9]{64}$/,
    );
    expect(hasTelemetryPatientDetail("Montgomery Asberg rating scale")).toBe(false);
    expect(queryTextForStorage("John Cunningham scales back his HIV medication")).toMatch(
      /^redacted-query:[a-f0-9]{64}$/,
    );
    expect(queryTextForStorage("John Cunningham signs consent for HIV testing")).toMatch(
      /^redacted-query:[a-f0-9]{64}$/,
    );
    expect(queryTextForStorage("patient will young with HIV")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("patient will young on clozapine")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("patient will young HIV positive")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("review will young recently tested positive for HIV")).toMatch(
      /^redacted-query:[a-f0-9]{64}$/,
    );
    expect(queryTextForStorage("will young now HIV positive")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("Will Prazosin help?")).toBe(false);
    expect(hasTelemetryPatientDetail("Will Esketamine help?")).toBe(false);
    expect(hasTelemetryPatientDetail("Will Tirzepatide help?")).toBe(false);
    expect(hasTelemetryPatientDetail("Will Fluoxetine help?")).toBe(false);
    expect(hasTelemetryPatientDetail("Will Venlafaxine cause hypertension?")).toBe(false);
    expect(hasTelemetryPatientDetail("Stevens-Johnson syndrome")).toBe(false);
    expect(hasTelemetryPatientDetail("Guillain-Barré syndrome")).toBe(false);
    expect(hasTelemetryPatientDetail("elowen quenby HIV")).toBe(true);
    expect(hasTelemetryPatientDetail("Elowen McDonald has HIV")).toBe(true);
    expect(queryTextForStorage("confirmed HIV in elowen harding")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen sterling")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen vincent")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in elowen bryant")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in Elowen Young")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in Elowen young")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in beverly bryant")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("discussed HIV with elowen vincent")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in Elowen Ip")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Wales")).toBe(true);
    expect(hasTelemetryPatientDetail("confirmed HIV in Elowen Darwin")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN QUENBY")).toBe(true);
    expect(queryTextForStorage("confirmed HIV in Elowen Quenby")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in Elowen Wales")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("confirmed HIV in Elowen Darwin")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(queryTextForStorage("CONFIRMED HIV IN ELOWEN QUENBY")).toMatch(/^redacted-query:[a-f0-9]{64}$/);
    expect(hasTelemetryPatientDetail("Can John Smith's disorder be managed with lithium?")).toBe(true);
    expect(queryTextForStorage("Can John Smith's disorder be managed with lithium?")).toMatch(
      /^redacted-query:[a-f0-9]{64}$/,
    );
    expect(hasTelemetryPatientDetail("Guideline for Seasonal Affective Disorder")).toBe(false);
    expect(hasTelemetryPatientDetail("Treatment for Major Depressive Disorder")).toBe(false);
    expect(hasTelemetryPatientDetail("clinical guidance for Avoidant Restrictive Food Intake Disorder")).toBe(false);
    expect(hasTelemetryPatientDetail("Guideline for Intermittent Explosive Disorder")).toBe(false);
    expect(hasTelemetryPatientDetail("Guideline for Intermittent Explosive disorder")).toBe(false);
    expect(hasTelemetryPatientDetail("Guideline for INTERMITTENT EXPLOSIVE DISORDER")).toBe(false);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN JOHN SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN MARY-JANE SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ANNE-MARIE SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN JOHN-PAUL SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE QUENBY")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN MARY-JANE J. SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN MARY-JANE J SMITH")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE J. QUENBY")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE J. NG")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE J. LI")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE J. WU")).toBe(true);
    expect(hasTelemetryPatientDetail("CONFIRMED HIV IN ELOWEN-JANE J. DE VRIES")).toBe(true);
    expect(hasTelemetryPatientDetail("Clozapine in South Asian patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in East Asian patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in South Asian Women")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in South Asians")).toBe(false);
    expect(hasTelemetryPatientDetail("CLOZAPINE IN SOUTH ASIAN PATIENTS")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in South Asian John Smith")).toBe(true);
    expect(hasTelemetryPatientDetail("Clozapine in Latin American patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in Native American patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in Black African patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in Black Caribbean patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in African Caribbean patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in Latin American John Smith")).toBe(true);
    expect(hasTelemetryPatientDetail("Clozapine in Arab Australian patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in British Asian patients")).toBe(false);
    expect(hasTelemetryPatientDetail("Clozapine in Arab Australian John Smith")).toBe(true);
    expect(hasTelemetryPatientDetail("Clozapine in British Asian John Smith")).toBe(true);
    const { isSafeTelemetryLabel } = await import("../src/lib/query-privacy");
    expect(isSafeTelemetryLabel("Neuroleptic Side Effects (AKG).pdf")).toBe(true);
  });
});

describe("answer persistence storage helper (PIA-3)", () => {
  it("drops the generated answer text at rest by default", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_ANSWER_TEXT: false } }));
    const { answerTextForStorage, answerPrivacyMetadata } = await import("../src/lib/query-privacy");

    // A generated answer can restate patient specifics echoed from the query.
    const phiAnswer = "Jane Citizen (MRN 123456) should have clozapine withheld below an ANC of 1.5.";
    expect(answerTextForStorage(phiAnswer)).toBeNull();
    expect(answerTextForStorage("")).toBeNull();
    expect(answerTextForStorage(null)).toBeNull();
    expect(answerTextForStorage(undefined)).toBeNull();
    expect(answerPrivacyMetadata()).toEqual({ answer_retained: false });
  });

  it("retains the answer text only when answer retention is explicitly enabled", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_ANSWER_TEXT: true } }));
    const { answerTextForStorage, answerPrivacyMetadata } = await import("../src/lib/query-privacy");

    expect(answerTextForStorage("Monitor FBC weekly for the first 18 weeks.")).toBe(
      "Monitor FBC weekly for the first 18 weeks.",
    );
    expect(answerTextForStorage(null)).toBeNull();
    expect(answerPrivacyMetadata()).toEqual({ answer_retained: true });
  });
});

describe("queryVocabularyAliasesForStorage (RET-H4-safe candidate aliases)", () => {
  it("returns only curated vocabulary canonicals matched by the query, never query text", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false } }));
    const { queryVocabularyAliasesForStorage } = await import("../src/lib/query-privacy");
    const { clinicalVocabularyEntries } = await import("../src/lib/clinical-vocabulary");
    const canonicals = new Set(clinicalVocabularyEntries().map((entry) => entry.canonical));

    // A query mixing a patient-identifying name with clinical vocabulary must only ever emit
    // the curated canonical — the name cannot appear because output strings come from the
    // fixed vocabulary table, not from the query.
    const aliases = queryVocabularyAliasesForStorage("John Citizen ANC threshold for depot");
    expect(aliases.length).toBeGreaterThan(0);
    for (const alias of aliases) {
      expect(canonicals.has(alias)).toBe(true);
      expect(alias.toLowerCase()).not.toContain("john");
      expect(alias.toLowerCase()).not.toContain("citizen");
    }
    expect(aliases).toContain("absolute neutrophil count");
    expect(aliases).toContain("long acting injectable");
  });

  it("returns nothing for queries with no vocabulary match", async () => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: false } }));
    const { queryVocabularyAliasesForStorage } = await import("../src/lib/query-privacy");
    expect(queryVocabularyAliasesForStorage("John Citizen follow up appointment")).toEqual([]);
  });

  it("rejects lowercase patient names in telemetry filter values while allowing clinical topics", async () => {
    const { hasTelemetryPatientDetail, isSafeTelemetryFilterValue, isSafeTelemetryLabel } =
      await import("../src/lib/query-privacy");
    expect(isSafeTelemetryFilterValue("alicia hart bipolar")).toBe(false);
    expect(isSafeTelemetryFilterValue("Kim Brown disorder controlled on lithium")).toBe(false);
    expect(isSafeTelemetryFilterValue("12 All Saints Road lithium review")).toBe(false);
    expect(isSafeTelemetryFilterValue("lithium at 12 Head Street")).toBe(false);
    expect(isSafeTelemetryFilterValue("lithium monitoring at 42 Channel Highway")).toBe(false);
    expect(isSafeTelemetryFilterValue("HIV diagnosis, address 12 Blood Road")).toBe(false);
    expect(hasTelemetryPatientDetail("lithium monitoring at 42 Channel Highway")).toBe(true);
    expect(hasTelemetryPatientDetail("HIV diagnosis, address 12 Blood Road")).toBe(true);
    expect(hasTelemetryPatientDetail("Home address is 23 Channel Drive")).toBe(true);
    expect(hasTelemetryPatientDetail("12 Blood St")).toBe(true);
    expect(hasTelemetryPatientDetail("Patient record A 765-4321 hours since admission: 12")).toBe(true);
    expect(hasTelemetryPatientDetail("record: ABC 4678-677 days since discharge")).toBe(true);
    expect(hasTelemetryPatientDetail("rec: 4678-677 days since discharge")).toBe(true);
    expect(hasTelemetryPatientDetail("How should I treat asha kulkarni for bipolar disorder")).toBe(true);
    expect(hasTelemetryPatientDetail("How should I treat Asha Kulkarni for bipolar disorder")).toBe(true);
    expect(hasTelemetryPatientDetail("How should I treat zara malik for bipolar disorder")).toBe(true);
    expect(hasTelemetryPatientDetail("holly bennett needs lithium")).toBe(true);
    expect(hasTelemetryPatientDetail("How should I treat mira desai for bipolar disorder")).toBe(true);
    expect(hasTelemetryPatientDetail("How should I treat tarun verma for bipolar disorder")).toBe(true);
    expect(hasTelemetryPatientDetail("tarun verma needs lithium")).toBe(true);
    expect(hasTelemetryPatientDetail("tarun verma is taking lithium")).toBe(true);
    expect(hasTelemetryPatientDetail("my patient is bram veldhorst")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient is zoran petrovic")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient's name is zoran petrovic")).toBe(true);
    expect(hasTelemetryPatientDetail("my patient is called: zoran petrovic")).toBe(true);
    expect(hasTelemetryPatientDetail("zoran petrovic, HIV positive")).toBe(true);
    expect(hasTelemetryPatientDetail("zoran petrovic, HIV-positive")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient's name is bo ng")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient is called: bo wu")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient's name: bo ng, HIV-positive")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient's name: bo Ng, HIV-positive")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient is called zoran petrovic")).toBe(true);
    expect(hasTelemetryPatientDetail("Patient is zoran petrovic with depression")).toBe(true);
    expect(hasTelemetryPatientDetail("My patient is zoran petrovic, what is the dose of lithium?")).toBe(true);
    expect(hasTelemetryPatientDetail("zoran petrovic was admitted for depression")).toBe(true);
    expect(hasTelemetryPatientDetail("How should a patient awaiting discharge be counselled?")).toBe(false);
    expect(isSafeTelemetryLabel("clozapine-monitoring-v2.pdf")).toBe(true);
    expect(hasTelemetryPatientDetail("my patient is kaito tanabe")).toBe(true);
    expect(hasTelemetryPatientDetail("review xanthe zvonkov today")).toBe(true);
    expect(hasTelemetryPatientDetail("HIV positive John West African ancestry")).toBe(true);
    expect(isSafeTelemetryFilterValue("HIV positive John West African ancestry")).toBe(false);
    expect(hasTelemetryPatientDetail("64 slice CT")).toBe(false);
    expect(isSafeTelemetryFilterValue("patient record no. 400-1000 mg clozapine")).toBe(false);
    expect(isSafeTelemetryFilterValue("12 head CT")).toBe(true);
    expect(isSafeTelemetryFilterValue("bipolar disorder")).toBe(true);
    expect(isSafeTelemetryFilterValue("clozapine monitoring")).toBe(true);
    expect(isSafeTelemetryFilterValue("prescribing guidance for COMT inhibitors")).toBe(true);
  });
});

// PR 4071 review (head c75661eb, 30 Dec 2026): ordinary clinical questions that main stores were
// held back as a record number or an address. Real identifiers must still be held back.
describe("PR 4071 review regressions: telemetry patient-detail reading", () => {
  const ORDINARY_QUESTIONS = [
    "ANC 500-1000",
    "after 2 seizures can they drive",
    "What are 3 factors that drive relapse",
    "after 2 seizures may drive",
    "platelets 150-400 before clozapine",
  ];
  const IDENTIFYING_TEXT = [
    "Sarah Jones UMRN 1234567",
    "John Smith DOB 12/03/1980",
    "Mary Brown MRN A1234567",
    "Peter Green Medicare 2123 45670 1",
    "8 Smith St",
    "8 smith st",
    "lives at 8 Smith St Perth",
    "12 Ocean View Drive",
    "12 May Street clozapine",
    "3 factors that drive relapse at 12 Ocean View Drive",
    "ANC 500-1000 for Jane Smith",
    "ANC 1234-5678",
    "MRN 1234-5678",
  ];

  it.each(ORDINARY_QUESTIONS)("reads the ordinary clinical question %j as holding no patient detail", async (query) => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { hasTelemetryPatientDetail, queryTextForStorage, scrubPotentialPhi } =
      await import("../src/lib/query-privacy");
    expect(hasTelemetryPatientDetail(query)).toBe(false);
    expect(scrubPotentialPhi(query)).toBe(query);
    expect(queryTextForStorage(query)).toBe(query);
  });

  it.each(IDENTIFYING_TEXT)("still holds back the identifying text %j", async (query) => {
    vi.doMock("@/lib/env", () => ({ env: { RAG_PERSIST_RAW_QUERY_TEXT: true } }));
    const { hasTelemetryPatientDetail, queryTextForStorage } = await import("../src/lib/query-privacy");
    expect(hasTelemetryPatientDetail(query)).toBe(true);
    const stored = queryTextForStorage(query);
    expect(stored).not.toBe(query);
    expect(stored).toMatch(/^redacted-query:|\[REDACTED_/);
  });
});
