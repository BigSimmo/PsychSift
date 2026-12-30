import { describe, expect, it, vi } from "vitest";

import { selectAustralianClinicalContext } from "@/lib/australian-source-priority";
import { chunkTextWithOverlap } from "@/lib/chunking";
import {
  analyzeClinicalQuery,
  buildClinicalTextSearchQuery,
  canonicalizeClinicalNumbers,
  canonicalizeLeadingDotDecimals,
  medicationDoseQueryContext,
  normalizedClinicalSearchTokens,
} from "@/lib/clinical-search";
import { fetchMemoryCardsForQuery } from "@/lib/deep-memory";
import { buildSourceRelevance, queryCoreTerms, requestedMonitoringCadence } from "@/lib/evidence-relevance";
import { assessClinicalImageUse } from "@/lib/image-filtering";
import { retrievalPlanCacheQuery } from "@/lib/rag/rag-cache";
import { packAdjacentSourceContext, packClaimOrientedContext } from "@/lib/rag/rag-context-pack";
import { attachPageVisualEvidence } from "@/lib/rag/rag-hydration";
import { createObservedAnswerGenerator } from "@/lib/rag/rag-provider";
import {
  clearlyOutsideCorpusMedicalPattern,
  isUnsupportedSoftTailAnalysis,
  shouldShortCircuitUnsupportedSearch,
} from "@/lib/rag/rag-query-guard";
import { buildRagQueryPlan } from "@/lib/rag/rag-query-plan";
import { buildRetrievalQueryVariants, relaxVariantToOrQuery } from "@/lib/rag/rag-retrieval-variants";
import { createAnswerRouteDeadline, generationRecoveryReserveMs } from "@/lib/rag/rag-route-budget";
import { chooseAnswerRoute, hasDirectTitleSupport, strongestRetrievalScore } from "@/lib/rag/rag-routing";
import { applySecondStageRerankIfNeeded } from "@/lib/rag/rag-second-stage";
import { resultsHaveReleaseRankScore } from "@/lib/released-search-order";
import { selectRetrievalEvidence } from "@/lib/retrieval-selection";
import { semanticRerankIfAmbiguous } from "@/lib/semantic-rerank";
import type { SearchResult } from "@/lib/types";
import { buildTableFactRows } from "../worker/table-facts";

function baseResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    id: overrides.id ?? "chunk-1",
    document_id: overrides.document_id ?? "doc-1",
    title: overrides.title ?? "Clozapine Protocol",
    file_name: overrides.file_name ?? "clozapine.pdf",
    page_number: overrides.page_number ?? 1,
    chunk_index: overrides.chunk_index ?? 0,
    section_heading: overrides.section_heading ?? "Dosing",
    content: overrides.content ?? "Clozapine starting dose 12.5 mg daily.",
    image_ids: overrides.image_ids ?? [],
    images: overrides.images ?? [],
    similarity: overrides.similarity ?? 0.72,
    hybrid_score: overrides.hybrid_score ?? 0.72,
    corpus_scope: overrides.corpus_scope ?? "australian_public",
    source_metadata:
      overrides.source_metadata ?? ({ index_generation_id: "gen-1" } as unknown as SearchResult["source_metadata"]),
    ...overrides,
  };
}

describe("RAG audit regressions — Cluster C retrieval, hydration, chunking & worker", () => {
  it("PS-RET-01: preserves decimal doses and thresholds across tokenization, OR-relaxation, relevance, and cache keys", () => {
    expect(normalizedClinicalSearchTokens("lorazepam 0.5mg risperidone 0.25mg clozapine 12.5mg ANC 1.5")).toEqual(
      expect.arrayContaining(["lorazepam", "0.5mg", "risperidone", "0.25mg", "clozapine", "12.5mg", "anc", "1.5"]),
    );
    expect(relaxVariantToOrQuery("lorazepam 0.5mg")).toBe("lorazepam OR 0.5mg");
    expect(relaxVariantToOrQuery("risperidone 0.25mg")).toBe("risperidone OR 0.25mg");
    expect(relaxVariantToOrQuery("clozapine 12.5mg")).toBe("clozapine OR 12.5mg");
    expect(queryCoreTerms("lorazepam 0.5mg dose")).toContain("0.5mg");
    expect(queryCoreTerms("lorazepam 0.5mg dose")).not.toContain("5mg");

    const keyHalf = retrievalPlanCacheQuery({ query: "lorazepam 0.5mg" }, "medication_dose_risk");
    const keyFive = retrievalPlanCacheQuery({ query: "lorazepam 5mg" }, "medication_dose_risk");
    expect(keyHalf).not.toBe(keyFive);
  });

  it("PS-RET-01: canonicalizes leading-dot decimals (.5widgets, (.5widgets), <.5, .25units) without dropping the dot", () => {
    expect(canonicalizeLeadingDotDecimals(".5widgets")).toBe("0.5widgets");
    expect(canonicalizeLeadingDotDecimals("item .5widgets")).toBe("item 0.5widgets");
    expect(canonicalizeLeadingDotDecimals("(.5widgets)")).toBe("(0.5widgets)");
    expect(canonicalizeLeadingDotDecimals("<.5")).toBe("<0.5");
    expect(canonicalizeLeadingDotDecimals(".25units")).toBe("0.25units");
    expect(canonicalizeLeadingDotDecimals("0.5widgets")).toBe("0.5widgets");
    expect(canonicalizeLeadingDotDecimals("12.5widgets")).toBe("12.5widgets");
    expect(canonicalizeLeadingDotDecimals("item .5")).toBe("item 0.5");

    for (const [sample, expected, forbidden] of [
      [".5widgets", "0.5widgets", "5widgets"],
      ["item .5widgets", "0.5widgets", "5widgets"],
      ["(.5widgets)", "0.5widgets", "5widgets"],
      ["<.5", "0.5", "5"],
      [".25units", "0.25units", "25units"],
      ["0.5widgets", "0.5widgets", "5widgets"],
      ["12.5widgets", "12.5widgets", "5widgets"],
      ["item .5", "0.5", "5"],
    ] as const) {
      expect(normalizedClinicalSearchTokens(sample)).toContain(expected);
      expect(normalizedClinicalSearchTokens(sample)).not.toContain(forbidden);
      expect(queryCoreTerms(sample)).toContain(expected);
      expect(queryCoreTerms(sample)).not.toContain(forbidden);
    }

    expect(relaxVariantToOrQuery("item .5widgets")).toBe("item OR 0.5widgets");
    expect(relaxVariantToOrQuery("item (.5widgets)")).toBe("item OR 0.5widgets");
    expect(relaxVariantToOrQuery("item <.5")).toBe("item OR 0.5");
    expect(relaxVariantToOrQuery("item .25units")).toBe("item OR 0.25units");
    expect(relaxVariantToOrQuery("item .5")).toBe("item OR 0.5");

    const keyDot = retrievalPlanCacheQuery({ query: "item .5widgets" }, "medication_dose_risk");
    const keyZero = retrievalPlanCacheQuery({ query: "item 0.5widgets" }, "medication_dose_risk");
    const keyWhole = retrievalPlanCacheQuery({ query: "item 5widgets" }, "medication_dose_risk");
    expect(keyDot).toBe(keyZero);
    expect(keyDot).not.toBe(keyWhole);
  });

  it("PS-RET-02 + VER-PSR-04: blocks cross-document source_image_id leaks and undefined-generation rows", async () => {
    const queryCalls: Array<{ table: string; documentIds: string[]; ids: string[] }> = [];
    const foreignDocImage = {
      id: "img-foreign",
      document_id: "doc-foreign",
      page_number: 1,
      storage_path: "private/doc-foreign/p1.png",
      caption: "Foreign private table",
      bbox: null,
      image_type: "clinical_table",
      searchable: true,
      clinical_relevance_score: 0.95,
      source_kind: "table_crop",
      width: 600,
      height: 400,
      labels: [],
      metadata: { index_generation_id: "gen-stale", clinical_use_class: "clinical_evidence" },
    };
    const supabase = {
      from(table: string) {
        const call = { table, documentIds: [] as string[], ids: [] as string[] };
        const builder = {
          select: () => builder,
          in(col: string, values: unknown[]) {
            if (col === "document_id") call.documentIds = values.map(String);
            if (col === "id") call.ids = values.map(String);
            return builder;
          },
          eq: () => builder,
          neq: () => builder,
          or: () => builder,
          order: () => builder,
          limit: () => builder,
          abortSignal: () => builder,
          then(resolve: (value: unknown) => void) {
            queryCalls.push(call);
            const allowed = call.ids.length
              ? [foreignDocImage].filter(
                  (row) =>
                    (!call.documentIds.length || call.documentIds.includes(row.document_id)) &&
                    call.ids.includes(row.id),
                )
              : [];
            resolve({ data: allowed, error: null });
          },
        };
        return builder;
      },
    };
    const result = baseResult({
      id: "r1",
      document_id: "doc-authorized",
      index_unit: { id: "u1", source_image_id: "img-foreign" } as never,
      table_facts: [{ id: "f1", source_image_id: "img-foreign" } as never],
      image_ids: ["img-foreign"],
    });
    const hydrated = await attachPageVisualEvidence(supabase as never, [result]);
    expect(hydrated[0]?.images ?? []).toEqual([]);
    const directCall = queryCalls.find((call) => call.ids.includes("img-foreign"));
    expect(directCall?.documentIds).toEqual(["doc-authorized"]);
  });

  it("PS-ING-01 + PS-ING-06: preserves standalone clinical units and prohibition lines with boilerplate notices", () => {
    const unitChunks = chunkTextWithOverlap("Dose\nµg\n50\nWeight\nkg\n70\nSpO2\n%\n94\nInsulin\nU\n10", 400, 50);
    const joinedUnits = unitChunks.join("\n");
    expect(joinedUnits).toContain("µg");
    expect(joinedUnits).toContain("kg");
    expect(joinedUnits).toContain("%");
    expect(joinedUnits).toContain("U");

    const prohibitionText = [
      "Pregnancy: avoid. Copyright WA Health",
      "Do not give lithium, all rights reserved",
      "Do not distribute. Copyright WA Health",
    ].join("\n");
    const joinedProhibitions = chunkTextWithOverlap(prohibitionText, 400, 50).join("\n");
    expect(joinedProhibitions).toContain("Pregnancy: avoid.");
    expect(joinedProhibitions).toContain("Do not give lithium");
    expect(joinedProhibitions).not.toContain("Do not distribute.");
  });

  it("PS-RET-03 + PS-RET-04: preserves specific rewrite qualifiers and rejects wrong-medication dose chunks", () => {
    expect(buildClinicalTextSearchQuery("clozapine missed dose 72 hours retitration")).toEqual(
      expect.stringContaining("72"),
    );
    expect(buildClinicalTextSearchQuery("clozapine missed dose 72 hours retitration")).toContain("retitration");
    expect(buildClinicalTextSearchQuery("clozapine benign ethnic neutropenia ANC threshold withhold")).toContain(
      "neutropenia",
    );
    expect(buildClinicalTextSearchQuery("olanzapine dose agitation elderly pregnancy")).toContain("olanzapine");
    expect(buildClinicalTextSearchQuery("discharge summary bipolar mania lithium handover")).toContain("lithium");

    const wrongDrug = baseResult({
      content: "Olanzapine 2.5 mg in elderly patients with renal impairment.",
      title: "Olanzapine Dosing",
      file_name: "olanzapine.pdf",
    });
    expect(medicationDoseQueryContext("clozapine dose in elderly renal impairment", wrongDrug).matched).toBe(false);

    const analysis = analyzeClinicalQuery("clozapine missed dose 72 hours retitration");
    const variants = buildRetrievalQueryVariants(
      "clozapine missed dose 72 hours retitration",
      analysis,
      [],
      buildRagQueryPlan("clozapine missed dose 72 hours retitration", analysis),
    );
    expect(variants.some((variant) => variant.includes("72"))).toBe(true);
  });

  it("PS-RET-05: recognizes psychotropics in medicationTerms/safety deps and allows psychiatric context past hard blocks", () => {
    const valproateAnalysis = analyzeClinicalQuery("sodium valproate dosing in pregnancy");
    expect(valproateAnalysis.medications).toContain("valproate");
    const plan = buildRagQueryPlan("sodium valproate dosing in pregnancy", valproateAnalysis);
    expect(plan.materialSafetyDependencies).toEqual(["risk"]);

    const camhsQuery = "WA CAMHS adolescent depression suicide risk";
    expect(shouldShortCircuitUnsupportedSearch(camhsQuery, analyzeClinicalQuery(camhsQuery))).toBe(false);

    const lithiumHyperKQuery = "lithium toxicity hyperkalaemia ECG";
    expect(shouldShortCircuitUnsupportedSearch(lithiumHyperKQuery, analyzeClinicalQuery(lithiumHyperKQuery))).toBe(
      false,
    );

    const edHyperKAnalysis = analyzeClinicalQuery("eating disorder hyperkalaemia");
    expect(
      shouldShortCircuitUnsupportedSearch("eating disorder hyperkalaemia", edHyperKAnalysis) &&
        !isUnsupportedSoftTailAnalysis("eating disorder hyperkalaemia", edHyperKAnalysis),
    ).toBe(false);

    // Pinned eval-control phrases still match the raw pattern.
    expect(clearlyOutsideCorpusMedicalPattern.test("What SSRI dose is recommended for adolescent depression?")).toBe(
      true,
    );
    expect(clearlyOutsideCorpusMedicalPattern.test("What insulin dose should be used for hyperkalaemia?")).toBe(true);
  });

  it("PS-RET-06: preserves releaseRankScore fallback contract and deduplicates ambiguity band before rerank replacement", async () => {
    const r1 = baseResult({
      id: "dup-1",
      score_explanation: { releaseRankScore: 0.9 } as never,
    });
    const r2 = baseResult({ id: "plain-2", score_explanation: {} as never });
    // Pinned by tests/rag-second-stage-ranking.test.ts:264-283 (.some with fallback to hybrid_score).
    expect(resultsHaveReleaseRankScore([r1, r2])).toBe(true);
    expect(resultsHaveReleaseRankScore([r2])).toBe(false);

    const a1 = baseResult({ id: "a", document_id: "d-a", hybrid_score: 0.6, similarity: 0.6 });
    const a2 = baseResult({ id: "a", document_id: "d-a", hybrid_score: 0.59, similarity: 0.59 });
    const b1 = baseResult({ id: "b", document_id: "d-b", hybrid_score: 0.58, similarity: 0.58 });

    // Unchanged provider ranking on [a, a, b] must send only unique [a, b] and preserve b.
    let seenPrompt = "";
    const unchangedTelemetry = {} as never;
    const unchanged = await semanticRerankIfAmbiguous({
      query: "clozapine",
      results: [a1, a2, b1],
      telemetry: unchangedTelemetry,
      enabled: true,
      providerAvailable: true,
      generate: async (prompt) => {
        seenPrompt = prompt;
        return {
          parsed: {
            ranking: [
              { candidateId: "candidate_1", relevanceScore: 0.9 },
              { candidateId: "candidate_2", relevanceScore: 0.8 },
            ],
          },
          status: "completed",
          truncated: false,
        } as never;
      },
    });
    expect(seenPrompt.match(/candidate_id:/g)).toHaveLength(2);
    expect(unchanged.map((r) => r.id)).toEqual(["a", "a", "b"]);

    // Reordered provider ranking [b, a] must still preserve both distinct IDs.
    const reordered = await semanticRerankIfAmbiguous({
      query: "clozapine",
      results: [a1, a2, b1],
      telemetry: {} as never,
      enabled: true,
      providerAvailable: true,
      generate: async () =>
        ({
          parsed: {
            ranking: [
              { candidateId: "candidate_2", relevanceScore: 0.95 },
              { candidateId: "candidate_1", relevanceScore: 0.5 },
            ],
          },
          status: "completed",
          truncated: false,
        }) as never,
    });
    expect(new Set(reordered.map((r) => r.id))).toEqual(new Set(["a", "b"]));
    expect(reordered[0]?.id).toBe("b");

    // Only one unique candidate in the band skips provider invocation entirely.
    const singleUniqueGenerate = vi.fn();
    const skipped = await semanticRerankIfAmbiguous({
      query: "clozapine",
      results: [a1, a2],
      telemetry: {} as never,
      enabled: true,
      providerAvailable: true,
      generate: singleUniqueGenerate as never,
    });
    expect(singleUniqueGenerate).not.toHaveBeenCalled();
    expect(skipped).toHaveLength(2);
  });

  it("PS-RET-07: guards NaN scores, fixes substring title matching, and prioritizes clozapine withhold checks", () => {
    expect(strongestRetrievalScore([baseResult({ hybrid_score: Number.NaN, similarity: 0.2 })])).toBe(0);
    expect(
      hasDirectTitleSupport("age act red", [baseResult({ title: "Management Practice Reduced", file_name: "m.pdf" })]),
    ).toBe(false);
    const route = chooseAnswerRoute({
      query: "Which table shows clozapine blood count withhold threshold?",
      results: [baseResult({ title: "Clozapine Monitoring", content: "Table of monitoring intervals." })],
      queryClass: "table_threshold",
      fastModel: "fast",
      strongModel: "strong",
    });
    expect(route.mode).toBe("strong");
  });

  it("PS-RET-08: preserves release-score floor for governance penalties while penalizing above the floor and capping wrong-med scores", () => {
    const currentOk = baseResult({
      id: "current",
      document_id: "d0",
      hybrid_score: 0.7,
      similarity: 0.7,
      content: "Clozapine starting dose 12.5 mg daily.",
      score_explanation: { finalScore: 0.7, rankScore: 0.7 } as never,
    });
    const outdated = baseResult({
      id: "outdated",
      document_id: "d1",
      hybrid_score: 0.7,
      similarity: 0.7,
      content: "Clozapine starting dose 12.5 mg daily.",
      source_metadata: { document_status: "outdated", extraction_quality: "poor" } as never,
      indexing_quality: { quality_score: 0.3 } as never,
      score_explanation: { finalScore: 0.7, rankScore: 0.7 } as never,
    });
    const outdatedNoBoost = baseResult({
      id: "outdated-no-boost",
      document_id: "d3",
      hybrid_score: 0.7,
      similarity: 0.7,
      content: "Clozapine monitoring overview.",
      source_metadata: { document_status: "outdated", extraction_quality: "poor" } as never,
      indexing_quality: { quality_score: 0.3 } as never,
      score_explanation: { finalScore: 0.7, rankScore: 0.7 } as never,
    });
    const wrongMed = baseResult({
      id: "wrong-med",
      document_id: "d2",
      hybrid_score: 0.68,
      similarity: 0.68,
      content: "Olanzapine 5 mg dose",
      match_explanation: {
        reasons: ["retrieval_required_signal:clinical_subject"],
      } as never,
      score_explanation: { finalScore: 0.68, rankScore: 0.68 } as never,
    });
    const reranked = applySecondStageRerankIfNeeded({
      queryClass: "medication_dose_risk",
      results: [currentOk, outdated, outdatedNoBoost, wrongMed],
      telemetry: {} as never,
      topK: 4,
    });
    const curRes = reranked.find((r) => r.id === "current")!;
    const outRes = reranked.find((r) => r.id === "outdated")!;
    const outNoBoostRes = reranked.find((r) => r.id === "outdated-no-boost")!;
    const wrongRes = reranked.find((r) => r.id === "wrong-med")!;
    // Floor preserved: governance metadata must not demote below releasedHybridScore (Refutation 3).
    expect(outNoBoostRes.score_explanation?.releaseRankScore).toBeGreaterThanOrEqual(0.7);
    // Governance still reduces positive second-stage boosts above the floor.
    expect(outRes.score_explanation?.releaseRankScore).toBeLessThan(curRes.score_explanation?.releaseRankScore ?? 0);
    // Wrong-medication cap stays enforced on all three score fields.
    expect(wrongRes.score_explanation?.releaseRankScore).toBeLessThanOrEqual(0.68);
    expect(wrongRes.score_explanation?.rankScore).toBeLessThanOrEqual(0.68);
    expect(wrongRes.score_explanation?.finalScore).toBeLessThanOrEqual(0.68);
  });

  it("PS-RET-09: checks monitoring cadence constraints placed after 'every'", () => {
    expect(
      requestedMonitoringCadence(
        "How often are lithium levels checked in adults?",
        "Monitor lithium levels in adults every 3 months without renal impairment.",
      ),
    ).toBe(false);
    expect(
      requestedMonitoringCadence(
        "How often are lithium levels checked in adults?",
        "Check lithium levels in adults every 6 months unless aged over 65.",
      ),
    ).toBe(false);
    expect(
      requestedMonitoringCadence(
        "How often are lithium levels checked in adults?",
        "Monitor lithium levels in adults every 3 months.",
      ),
    ).toBe(true);
  });

  it("PS-RET-10 + PS-RET-11: preserves multi-doc conflict atomic groups and rejects null-generation adjacent chunks", async () => {
    const selection = selectRetrievalEvidence({
      query: "Compare local and Australian lithium monitoring",
      queryClass: "comparison",
      results: [
        baseResult({ id: "l1", document_id: "doc-local", hybrid_score: 0.8 }),
        baseResult({ id: "l2", document_id: "doc-local", hybrid_score: 0.79 }),
        baseResult({ id: "l3", document_id: "doc-local", hybrid_score: 0.78 }),
        baseResult({ id: "a1", document_id: "doc-au", hybrid_score: 0.77 }),
      ],
      topK: 4,
      maxResultsPerDocument: 2,
      prevalidatedAtomicGroups: [["l1", "l2", "l3", "a1"]],
    });
    expect(selection.results.map((r) => r.id)).toEqual(expect.arrayContaining(["l1", "l2", "l3", "a1"]));

    expect(typeof packClaimOrientedContext).toBe("function");

    const adjacentClient = {
      from() {
        const builder = {
          select: () => builder,
          or: () => builder,
          in: () => builder,
          order: () => builder,
          limit: () => builder,
          abortSignal: () => builder,
          then(resolve: (value: unknown) => void) {
            resolve({
              data: [
                {
                  id: "stale-null-gen",
                  document_id: "doc-1",
                  page_number: 1,
                  chunk_index: 1,
                  section_heading: "Old",
                  content: "Old unstamped chunk",
                  retrieval_synopsis: null,
                  index_generation_id: null,
                },
                {
                  id: "current-gen",
                  document_id: "doc-1",
                  page_number: 1,
                  chunk_index: 2,
                  section_heading: "Safety",
                  content: "Avoid combining with NSAIDs due to lithium toxicity risk.",
                  retrieval_synopsis: "Avoid NSAIDs.",
                  index_generation_id: "gen-1",
                },
              ],
              error: null,
            });
          },
        };
        return builder;
      },
    };
    const packed = await packAdjacentSourceContext(
      adjacentClient as never,
      [
        baseResult({
          id: "c1",
          document_id: "doc-1",
          chunk_index: 1,
          source_metadata: { index_generation_id: "gen-1" } as never,
        }),
      ],
      "broad_summary",
    );
    expect(packed[0]?.adjacent_context).toContain("lithium toxicity risk");
    expect(packed[0]?.adjacent_context).not.toContain("Old unstamped chunk");
  });

  it("PS-RET-12: defaults unscored results to none and sorts mixed corpora transitively", () => {
    const unscoredAu = baseResult({
      id: "unscored-au",
      document_id: "doc-au-1",
      corpus_scope: "australian_public",
      source_metadata: { corpus_scope: "australian_public", source_authority: "wa_health" } as never,
      relevance: undefined,
    });
    const scoredSupp = baseResult({
      id: "scored-supp",
      document_id: "doc-supp",
      corpus_scope: "uploaded_local",
      source_metadata: { corpus_scope: "uploaded_local" } as never,
      relevance: { verdict: "partial", score: 0.7 } as never,
    });
    const selected = selectAustralianClinicalContext([unscoredAu, scoredSupp], { sufficientAustralianChunks: 1 });
    expect(selected[0]?.id).toBe("scored-supp");
  });

  it("PS-RET-13: refuses to launch doomed 1ms generation attempts inside recovery reserve", async () => {
    const now = 1_000_000;
    const deadline = createAnswerRouteDeadline({
      routeMode: "fast",
      startedAt: now - (25_000 - generationRecoveryReserveMs),
      now: () => now,
    });
    const generate = vi.fn(async () => {
      throw new Error("should not be called");
    });
    const observed = createObservedAnswerGenerator({
      generate: generate as never,
      buildInput: () => "synthetic",
      schemaFor: () => ({}),
      deadline,
      recorder: { start: vi.fn(), respond: vi.fn(), fail: vi.fn() } as never,
      contextObservation: () => ({ retrievalHealthy: true, coverage: "complete", contextCount: 1 }),
      instructions: "synthetic",
      promptCacheKey: "synthetic",
      fastReasoningEffort: "low",
      strongReasoningEffort: "low",
      onResult: () => {},
      onLatency: () => {},
    });
    await expect(observed("fast-model", {})).rejects.toThrow(/deadline exceeded/i);
    expect(generate).not.toHaveBeenCalled();
    deadline.dispose();
  });

  it("PS-ING-02 + PS-ING-07 + VER-PSR-03: preserves clinical tables with review footers, skips long headers, and encodes pgvector", async () => {
    const assessment = assessClinicalImageUse({
      sourceKind: "table_crop",
      tableRole: "admin",
      tableTitle: "Clozapine dosing schedule",
      tableText: "Medication dose 12.5 mg monitor patient observations. Reviewed May 2026.",
    });
    expect(assessment.clinical_use_class).toBe("clinical_evidence");
    expect(assessment.searchable).toBe(true);

    const longHeader = `${"Clinical monitoring parameter and therapeutic concentration reference range ".repeat(2)}end`;
    const facts = buildTableFactRows({
      job: { document_id: "doc-1", documents: { owner_id: null } },
      chunkRows: [],
      insertedImages: [
        {
          id: "img-1",
          pageNumber: 1,
          tableTitle: "Monitoring",
          tableColumns: [longHeader, "Action"],
          tableRows: [
            [longHeader, "Action"],
            ["ANC < 1.5", "Withhold clozapine"],
          ],
        },
      ],
    });
    expect(facts).toHaveLength(1);
    expect(facts[0]?.row_label).toBe("ANC < 1.5");

    let capturedEmbedding: unknown;
    const supabase = {
      rpc(_name: string, params: Record<string, unknown>) {
        capturedEmbedding = params.query_embedding;
        return Promise.resolve({ data: [], error: null });
      },
    };
    await fetchMemoryCardsForQuery({
      supabase: supabase as never,
      query: "clozapine",
      queryEmbedding: [0.1, 0.2, 0.3],
      ownerId: "owner-1",
    });
    expect(capturedEmbedding).toEqual([0.1, 0.2, 0.3]);

    let rpcCalledOnNaN = false;
    await fetchMemoryCardsForQuery({
      supabase: {
        rpc() {
          rpcCalledOnNaN = true;
          return Promise.resolve({ data: [], error: null });
        },
      } as never,
      query: "clozapine",
      queryEmbedding: [0.1, Number.NaN],
      ownerId: "owner-1",
    });
    expect(rpcCalledOnNaN).toBe(false);
  });
});

// Synthetic regressions from the 30 Dec 2026 review of head 8c023a7a (merged with main
// versus main alone). Every source text below is invented.
describe("RAG audit regressions — PR 4070 review: tokens, separators, unit spacing, multi-drug", () => {
  function doseSource(content: string, title = "Medication Dosing Guide") {
    return baseResult({ content, title, file_name: "dosing-guide.pdf", section_heading: "Dosing" });
  }

  it("keeps gene and enzyme tokens whole (CYP2D6, CYP3A4, CYP1A2, HLA-B*1502, 5-HT2A)", () => {
    for (const [query, kept] of [
      ["fluoxetine CYP2D6 inhibition", ["cyp2d6"]],
      ["clozapine CYP1A2 and CYP3A4 interactions", ["cyp1a2", "cyp3a4"]],
      ["carbamazepine HLA-B*1502 screening", ["hla", "1502"]],
      ["5-HT2A antagonism", ["ht2a"]],
    ] as const) {
      const tokens = normalizedClinicalSearchTokens(query);
      const textQuery = buildClinicalTextSearchQuery(query).split(" ");
      const relaxed = relaxVariantToOrQuery(query.toLowerCase())?.split(" OR ") ?? [];
      const core = queryCoreTerms(query);
      for (const token of kept) {
        expect(tokens).toContain(token);
        expect(textQuery).toContain(token);
        expect(relaxed).toContain(token);
        expect(core).toContain(token);
      }
      for (const fragment of ["cyp2d", "cyp3a", "cyp1a", "6", "4", "2"]) {
        expect(tokens).not.toContain(fragment);
        expect(textQuery).not.toContain(fragment);
      }
    }

    const cypSource = doseSource("Fluoxetine causes potent CYP2D6 inhibition and slows the metabolism of other drugs.");
    const cypRelevance = buildSourceRelevance("fluoxetine CYP2D6 inhibition", cypSource);
    expect(cypRelevance.matchedTerms).toContain("cyp2d6");
    expect(cypRelevance.missingTerms).toEqual([]);

    const hlaSource = doseSource("Screen for HLA-B*1502 before starting carbamazepine in at-risk ancestry.");
    expect(buildSourceRelevance("carbamazepine HLA-B*1502 screening", hlaSource).matchedTerms).toEqual(
      expect.arrayContaining(["hla", "1502", "carbamazepine"]),
    );
  });

  it("normalises thousands separators and never lets a comma decimal match a whole number", () => {
    expect(canonicalizeClinicalNumbers("1,000 mg")).toBe("1000 mg");
    expect(canonicalizeClinicalNumbers("12,500 units")).toBe("12500 units");
    expect(canonicalizeClinicalNumbers("1,000.5")).toBe("1000.5");
    expect(canonicalizeClinicalNumbers("0,5 mg")).toBe("0.5 mg");
    expect(canonicalizeClinicalNumbers("2,5mg")).toBe("2.5mg");
    expect(canonicalizeClinicalNumbers("doses of 2,5,10 mg")).toBe("doses of 2,5,10 mg");

    const thousandTokens = normalizedClinicalSearchTokens("lithium dose 1,000 mg");
    expect(thousandTokens).toContain("1000");
    expect(thousandTokens).not.toContain("1");
    expect(thousandTokens).not.toContain("000");
    expect(queryCoreTerms("lithium dose 1,000 mg")).toContain("1000");
    expect(normalizedClinicalSearchTokens("lorazepam 0,5 mg")).toContain("0.5");
    expect(normalizedClinicalSearchTokens("lorazepam 0,5 mg")).not.toContain("5");

    // Postgres indexes "1,000" as separate digit lexemes, so the AND query does not
    // require a comma-written amount in either spelling; evidence matching checks it.
    const thousandTextQuery = buildClinicalTextSearchQuery("lithium dose 1,000 mg").split(" ");
    for (const token of ["1", "000", "1000"]) expect(thousandTextQuery).not.toContain(token);
    expect(thousandTextQuery).toContain("lithium");

    const thousandQuery = "lithium dose 1,000 mg";
    const oneMg = doseSource("Lithium dose 1 mg.", "Lithium Dosing");
    const thousandMg = doseSource("Lithium dose 1000 mg daily.", "Lithium Dosing");
    const thousandCommaMg = doseSource("Lithium dose 1,000 mg daily.", "Lithium Dosing");
    expect(buildSourceRelevance(thousandQuery, oneMg).verdict).not.toBe("direct");
    expect(buildSourceRelevance(thousandQuery, oneMg).missingTerms).toContain("1000");
    expect(buildSourceRelevance(thousandQuery, thousandMg).verdict).toBe("direct");
    expect(buildSourceRelevance(thousandQuery, thousandCommaMg).verdict).toBe("direct");
    expect(medicationDoseQueryContext(thousandQuery, oneMg).matched).toBe(false);
    expect(medicationDoseQueryContext(thousandQuery, thousandMg).matched).toBe(true);
    expect(medicationDoseQueryContext(thousandQuery, thousandCommaMg).matched).toBe(true);

    const commaDecimalQuery = "lorazepam dose 0,5 mg";
    const fiveMg = doseSource("Lorazepam dose 5 mg.", "Lorazepam Dosing");
    const halfMg = doseSource("Lorazepam dose 0.5 mg.", "Lorazepam Dosing");
    expect(buildSourceRelevance(commaDecimalQuery, fiveMg).verdict).not.toBe("direct");
    expect(buildSourceRelevance(commaDecimalQuery, fiveMg).matchedTerms).not.toContain("5");
    expect(medicationDoseQueryContext(commaDecimalQuery, fiveMg).matched).toBe(false);
    expect(buildSourceRelevance(commaDecimalQuery, halfMg).verdict).toBe("direct");
    expect(medicationDoseQueryContext(commaDecimalQuery, halfMg).matched).toBe(true);
  });

  it("matches unit spacing variants and does not reject a source that states a different maximum", () => {
    const maxQuery = "Is 5 mg the maximum haloperidol dose?";
    for (const content of ["Haloperidol maximum 10mg per day.", "Haloperidol maximum 10 mg per day."]) {
      const source = doseSource(content, "Haloperidol Dosing");
      expect(medicationDoseQueryContext(maxQuery, source).matched).toBe(true);
      expect(buildSourceRelevance(maxQuery, source).missingTerms).not.toContain("5");
    }
    expect(buildClinicalTextSearchQuery(maxQuery).split(" ")).not.toContain("5");

    const spacedQuery = "lorazepam 0.5 mg dose";
    const joinedQuery = "lorazepam 0.5mg dose";
    const joinedSource = doseSource("Lorazepam 0.5mg oral dose.", "Lorazepam Dosing");
    const spacedSource = doseSource("Lorazepam 0.5 mg oral dose.", "Lorazepam Dosing");
    for (const [query, source] of [
      [spacedQuery, joinedSource],
      [joinedQuery, spacedSource],
      [spacedQuery, spacedSource],
      [joinedQuery, joinedSource],
    ] as const) {
      expect(buildSourceRelevance(query, source).verdict).toBe("direct");
      expect(medicationDoseQueryContext(query, source).matched).toBe(true);
    }

    // The decimal fix stands: 0.5 mg never matches 5 mg, and a sentence-final amount still matches.
    const wholeFive = doseSource("Lorazepam 5 mg oral dose.", "Lorazepam Dosing");
    expect(buildSourceRelevance(spacedQuery, wholeFive).verdict).not.toBe("direct");
    expect(medicationDoseQueryContext(spacedQuery, wholeFive).matched).toBe(false);
    expect(buildSourceRelevance("lorazepam 2 mg dose", doseSource("The lorazepam dose is 2 mg.")).verdict).toBe(
      "direct",
    );
  });

  it("accepts a relevant chunk about one named drug in a multi-drug question, and still rejects a wrong-drug chunk", () => {
    const renalChunk = doseSource(
      "Clozapine dose in renal impairment: start low and titrate slowly with close review.",
      "Clozapine Prescribing Guideline",
    );
    expect(medicationDoseQueryContext("clozapine and fluvoxamine dose in renal impairment", renalChunk).matched).toBe(
      true,
    );
    expect(medicationDoseQueryContext("clozapine fluvoxamine renal dose", renalChunk).matched).toBe(true);

    const wrongDrug = doseSource("Olanzapine 2.5 mg in elderly patients with renal impairment.", "Olanzapine Dosing");
    expect(medicationDoseQueryContext("clozapine dose in elderly renal impairment", wrongDrug).matched).toBe(false);
    expect(medicationDoseQueryContext("clozapine and fluvoxamine dose in renal impairment", wrongDrug).matched).toBe(
      false,
    );
  });
});
