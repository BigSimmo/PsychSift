import { describe, expect, it } from "vitest";
import {
  capturedRagCaseToGoldenCase,
  evaluateGoldenRetrievalCase,
  evaluateGoldenRetrievalErrorCase,
  loadGoldenRetrievalCases,
  parseArgs,
  resolveEvalConcurrency,
  resolveEvaluationCases,
  retrievalLimitForGoldenCase,
  summarizeGoldenRetrievalResults,
  textContainsClinicalTerm,
} from "../scripts/eval-retrieval";
import type { SearchResult } from "../src/lib/types";

function result(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    id: "chunk-1",
    document_id: "doc-1",
    title: "Clozapine Prescribing Administration Monitoring",
    file_name: "CG.MHSP.ClozapinePresAdminMonitor.pdf",
    page_number: 3,
    chunk_index: 0,
    section_heading: "ANC monitoring",
    content: "Withhold clozapine when ANC or FBC threshold values require repeat blood tests.",
    image_ids: [],
    similarity: 0.82,
    text_rank: 0.6,
    hybrid_score: 0.88,
    rrf_score: 0.03,
    images: [],
    ...overrides,
  };
}

describe("golden retrieval eval helpers", () => {
  it("loads the JSON fixture", () => {
    const cases = loadGoldenRetrievalCases("scripts/fixtures/rag-retrieval-golden.json");

    expect(cases.length).toBeGreaterThan(0);
    expect(cases[0]).toHaveProperty("query");
    expect(cases[0]).toHaveProperty("expectedQueryClass");
  });

  it("scores document recall, content recall, and MRR", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "case-1",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc", "withhold"],
        topK: 8,
        expectTableEvidence: false,
      },
      results: [result()],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 123,
    });

    expect(evaluated.documentRecallAt5).toBe(1);
    expect(evaluated.contentRecallAt5).toBe(1);
    expect(evaluated.reciprocalRankAt10).toBe(1);
    expect(evaluated.contentReciprocalRankAt10).toBe(1);
    expect(evaluated.failures).toEqual([]);
  });

  it("exposes total and phase latency telemetry in retrieval evaluation output", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "latency-telemetry",
        query: "What ANC threshold applies?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: [],
        topK: 8,
        expectTableEvidence: false,
      },
      results: [result()],
      telemetry: {
        query_class: "table_threshold",
        search_total_latency_ms: 321,
        retrieval_phase_latencies_ms: { query_classification: 12, metadata_and_memory_hydration: 34 },
      },
      latencyMs: 321,
    });

    expect(evaluated.searchTotalLatencyMs).toBe(321);
    expect(evaluated.retrievalPhaseLatenciesMs).toEqual({
      query_classification: 12,
      metadata_and_memory_hydration: 34,
    });
  });

  it("scores ideal graded signal ranking, coverage, and irrelevant sources", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "graded-ideal",
        query: "What ANC table threshold applies?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc"],
        topK: 10,
        expectTableEvidence: true,
      },
      results: [
        result({
          table_facts: [
            {
              id: "fact-1",
              document_id: "doc-1",
              source_chunk_id: "chunk-1",
              source_image_id: null,
              page_number: 3,
              table_title: "ANC thresholds",
              row_label: "Red",
              clinical_parameter: "ANC",
              threshold_value: "1.5",
              action: "Withhold",
              metadata: {},
            },
          ],
        }),
        result({
          id: "distractor",
          title: "Catering roster",
          file_name: "Roster.pdf",
          section_heading: "Meals",
          content: "Kitchen opening hours.",
        }),
      ],
      telemetry: { query_class: "table_threshold" },
      latencyMs: 10,
    });

    expect(evaluated.declaredSignalCount).toBe(3);
    expect(evaluated.ndcgAt10).toBe(1);
    expect(evaluated.requiredSignalCoverageAt10).toBe(1);
    expect(evaluated.irrelevantSourceRateAt10).toBe(0.5);
    expect(evaluated.topResults[0]).toMatchObject({
      relevanceGrade: 3,
      matchedDeclaredSignals: ["document:ClozapinePresAdminMonitor", "content:anc", "table_evidence"],
    });
    expect(evaluated.topResults[1]).toMatchObject({ relevanceGrade: 0, matchedDeclaredSignals: [] });
    expect(JSON.parse(JSON.stringify(evaluated)).topResults[0]).toMatchObject({
      relevanceGrade: 3,
      matchedDeclaredSignals: ["document:ClozapinePresAdminMonitor", "content:anc", "table_evidence"],
    });
    expect(summarizeGoldenRetrievalResults([evaluated])).toMatchObject({
      signal_metric_case_count: 1,
      ndcg_at_10: 1,
      required_signal_coverage_at_10: 1,
      irrelevant_source_rate_at_10: 0.5,
    });
  });

  it("penalises distractor promotion and reports missing required signals", () => {
    const testCase = {
      id: "graded-demotion",
      query: "What ANC threshold applies?",
      expectedQueryClass: "table_threshold",
      expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
      expectedContentTerms: ["anc", "withhold"],
      topK: 10,
      expectTableEvidence: false,
    };
    const answer = result({ content: "ANC monitoring applies." });
    const distractor = result({
      id: "distractor",
      title: "Catering roster",
      file_name: "Roster.pdf",
      section_heading: "Meals",
      content: "Kitchen opening hours.",
    });
    const ideal = evaluateGoldenRetrievalCase({
      testCase,
      results: [answer, distractor],
      telemetry: { query_class: "table_threshold" },
      latencyMs: 10,
    });
    const demoted = evaluateGoldenRetrievalCase({
      testCase,
      results: [distractor, answer],
      telemetry: { query_class: "table_threshold" },
      latencyMs: 10,
    });

    expect(demoted.ndcgAt10).toBeLessThan(ideal.ndcgAt10);
    expect(demoted.requiredSignalCoverageAt10).toBeCloseTo(2 / 3, 5);
    expect(demoted.irrelevantSourceRateAt10).toBe(0.5);
  });

  it("treats alternative content terms as one signal and table evidence as one signal", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "alternative-table",
        query: "What blood monitoring table applies?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: [["fbc", "full blood count"]],
        topK: 10,
        expectTableEvidence: true,
      },
      results: [
        result({
          title: "Other",
          file_name: "Other.pdf",
          content: "A full blood count is required.",
          index_unit: {
            id: "unit-1",
            unit_type: "table_threshold",
            title: "Blood monitoring",
            content: "Full blood count threshold",
            source_chunk_id: "chunk-1",
            source_image_id: null,
            page_start: 3,
            page_end: 3,
            heading_path: [],
            normalized_terms: ["full blood count"],
            quality_score: 1,
            extraction_mode: "deterministic",
            metadata: {},
          },
        }),
      ],
      telemetry: { query_class: "table_threshold" },
      latencyMs: 10,
    });

    expect(evaluated.declaredSignalCount).toBe(2);
    expect(evaluated.requiredSignalCoverageAt10).toBe(1);
    expect(evaluated.ndcgAt10).toBe(1);
    expect(evaluated.topResults[0]).toMatchObject({
      relevanceGrade: 2,
      matchedDeclaredSignals: ["content:fbc OR full blood count", "table_evidence"],
    });
  });

  it("uses explicit neutral values for cases with no declared retrieval signals", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "no-signals",
        query: "Broad query",
        expectedQueryClass: "broad_summary",
        expectedDocumentSubstrings: [],
        expectedContentTerms: [],
        topK: 10,
        expectTableEvidence: false,
      },
      results: [result()],
      telemetry: { query_class: "broad_summary" },
      latencyMs: 10,
    });

    expect(evaluated.declaredSignalCount).toBe(0);
    expect(evaluated.ndcgAt10).toBe(1);
    expect(evaluated.requiredSignalCoverageAt10).toBe(1);
    expect(evaluated.irrelevantSourceRateAt10).toBe(0);
    expect(evaluated.topResults[0]).toMatchObject({ relevanceGrade: null, matchedDeclaredSignals: [] });

    const summary = summarizeGoldenRetrievalResults([evaluated]);
    expect(summary.signal_metric_case_count).toBe(0);
    expect(summary.ndcg_at_10).toBe(1);
    expect(summary.required_signal_coverage_at_10).toBe(1);
    expect(summary.irrelevant_source_rate_at_10).toBe(0);
  });

  it("uses the same title, filename, and section semantics for content recall and signal grading", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "metadata-content-signal",
        query: "Which section covers myocarditis?",
        expectedQueryClass: "document_lookup",
        expectedDocumentSubstrings: [],
        expectedContentTerms: ["myocarditis"],
        topK: 10,
        expectTableEvidence: false,
      },
      results: [
        result({
          title: "Clozapine myocarditis protocol",
          file_name: "myocarditis-guidance.pdf",
          section_heading: "Myocarditis monitoring",
          content: "General clinical observations.",
          retrieval_synopsis: undefined,
        }),
      ],
      telemetry: { query_class: "document_lookup" },
      latencyMs: 10,
    });

    expect(evaluated.contentRecallAt5).toBe(1);
    expect(evaluated.requiredSignalCoverageAt10).toBe(1);
    expect(evaluated.ndcgAt10).toBe(1);
    expect(evaluated.irrelevantSourceRateAt10).toBe(0);
  });

  it("content_mrr@10 penalises answer passages that rank below distractors even when recall is perfect", () => {
    const testCase = {
      id: "content-rank",
      query: "What ANC threshold should withhold clozapine?",
      expectedQueryClass: "table_threshold" as const,
      expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
      expectedContentTerms: ["anc", "withhold"],
      topK: 8,
      expectTableEvidence: false,
    };
    // A distractor with no matching content terms sits above the real answer passage.
    const distractor = result({
      id: "chunk-distractor",
      title: "Unrelated Ward Policy",
      file_name: "CG.MHSP.ClozapinePresAdminMonitor.pdf",
      section_heading: "General notes",
      content: "This section covers unrelated logistics and has no matching clinical terms.",
      retrieval_synopsis: undefined,
    });
    const topRanked = evaluateGoldenRetrievalCase({
      testCase,
      results: [result(), distractor],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 100,
    });
    const demoted = evaluateGoldenRetrievalCase({
      testCase,
      results: [distractor, result()],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 100,
    });

    // Content recall is blind to ordering — both keep the answer passage in the top 5.
    expect(topRanked.contentRecallAt5).toBe(1);
    expect(demoted.contentRecallAt5).toBe(1);
    // Passage rank is not: demoting the answer passage to rank 2 halves each term's RR.
    expect(topRanked.contentReciprocalRankAt10).toBe(1);
    expect(demoted.contentReciprocalRankAt10).toBeCloseTo(0.5, 5);

    // The summary averages content_mrr only over cases that declare content terms.
    const noContentCase = evaluateGoldenRetrievalCase({
      testCase: { ...testCase, id: "no-content", expectedContentTerms: [] },
      results: [result()],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 100,
    });
    const summary = summarizeGoldenRetrievalResults([demoted, noContentCase]);
    expect(summary.content_mrr_case_count).toBe(1);
    expect(summary.content_mrr_at_10).toBeCloseTo(0.5, 4);
  });

  it("content_mrr@10 ignores document metadata when ranking answer-bearing passages", () => {
    const testCase = {
      id: "metadata-distractor",
      query: "What is the patient property safety plan?",
      expectedQueryClass: "document_lookup" as const,
      expectedDocumentSubstrings: ["Patient Property Safety Plan"],
      expectedContentTerms: ["patient", "property"],
      topK: 8,
      expectTableEvidence: false,
    };
    const metadataOnlyDistractor = result({
      id: "metadata-only",
      title: "Patient Property Safety Plan",
      file_name: "PatientPropertySafetyPlan.pdf",
      section_heading: "Patient property",
      content: "This unrelated passage describes roster logistics without the expected evidence.",
      retrieval_synopsis: undefined,
    });
    const answerPassage = result({
      id: "answer-passage",
      title: "Other Document",
      file_name: "Other.pdf",
      section_heading: "Unrelated heading",
      content: "The patient property process requires documenting valuables in the safety plan.",
      retrieval_synopsis: undefined,
    });

    const evaluated = evaluateGoldenRetrievalCase({
      testCase,
      results: [metadataOnlyDistractor, answerPassage],
      telemetry: { query_class: "document_lookup", retrieval_strategy: "hybrid" },
      latencyMs: 100,
    });

    expect(evaluated.contentRecallAt5).toBe(1);
    expect(evaluated.contentReciprocalRankAt10).toBeCloseTo(0.5, 5);
  });

  it("fetches enough results to score content_mrr@10 even when hit@K uses a smaller topK", () => {
    expect(
      retrievalLimitForGoldenCase({
        id: "top-k-8",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: ["anc"],
        topK: 8,
        expectTableEvidence: false,
      }),
    ).toBe(10);
    expect(
      retrievalLimitForGoldenCase({
        id: "top-k-12",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: ["anc"],
        topK: 12,
        expectTableEvidence: false,
      }),
    ).toBe(12);
  });

  it("uses the fixture cap for latency runs and keeps ten results for document-only quality cases", () => {
    const testCase = loadGoldenRetrievalCases("scripts/fixtures/rag-retrieval-golden.json")[0];
    const withContent = { ...testCase, topK: 8, expectedContentTerms: ["synthetic threshold"] };

    expect(retrievalLimitForGoldenCase(withContent, "latency")).toBe(8);
    expect(retrievalLimitForGoldenCase({ ...withContent, expectedContentTerms: [] })).toBe(10);
  });

  it("scores attached memory card and table metadata evidence at its result rank", () => {
    const testCase = {
      ...loadGoldenRetrievalCases("scripts/fixtures/rag-retrieval-golden.json")[0],
      expectedDocumentSubstrings: [],
      expectedContentTerms: ["memory phrase", "markdown phrase", "snippet phrase", "cells phrase"],
    };
    const evaluated = evaluateGoldenRetrievalCase({
      testCase,
      results: [
        result(),
        result({
          memory_cards: [
            {
              document_id: "doc-1",
              card_type: "section_summary",
              title: "Synthetic card",
              content: "memory phrase",
              normalized_terms: [],
              page_number: 3,
              source_chunk_ids: [],
              source_image_ids: [],
              confidence: 1,
            },
          ],
          table_facts: [
            {
              id: "fact-1",
              document_id: "doc-1",
              source_chunk_id: "chunk-1",
              source_image_id: null,
              page_number: 3,
              table_title: null,
              row_label: null,
              clinical_parameter: null,
              threshold_value: null,
              action: null,
              metadata: {
                accessible_table_markdown: "markdown phrase",
                table_text_snippet: "snippet phrase",
                cells: ["cells phrase"],
              },
            },
          ],
        }),
      ],
      telemetry: {},
      latencyMs: 100,
    });
    expect(evaluated.contentReciprocalRankAt10).toBe(0.5);
    expect(evaluated.contentRecallAt5).toBe(0);
  });

  it("matches legacy compact expected document names to current corpus titles", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "case-1",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc", "withhold"],
        topK: 8,
        expectTableEvidence: false,
      },
      results: [
        result({
          title: "Clozapine Prescribing, Administration And Monitoring(AKG)",
          file_name: "Clozapine Prescribing, Administration and Monitoring (AKG).pdf",
        }),
      ],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 123,
    });

    expect(evaluated.documentRecallAt5).toBe(1);
    expect(evaluated.reciprocalRankAt10).toBe(1);
    expect(evaluated.failures).toEqual([]);
  });

  it("matches clinical aliases and explicit alternatives for content recall", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "case-1",
        query: "What FBC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc", ["fbc", "full blood count"], ["withhold", "cease", "stop", "red"]],
        topK: 8,
        expectTableEvidence: true,
      },
      results: [
        result({
          content: "Clozapine table State WBC Neutrophil Outcome Red <3 <1.5. Continue with regular blood tests.",
          images: [
            {
              id: "image-1",
              page_number: 3,
              storage_path: "private/table.png",
              caption: "Clozapine blood monitoring table.",
              image_type: "clinical_table",
              searchable: true,
            },
          ],
        }),
      ],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "hybrid" },
      latencyMs: 123,
    });

    expect(evaluated.contentRecallAt5).toBe(1);
    expect(evaluated.failures).toEqual([]);
  });

  it("recognizes current safety-plan and alcohol-withdrawal titles", () => {
    const safetyPlan = evaluateGoldenRetrievalCase({
      testCase: {
        id: "safety-plan-title",
        query: "What should a patient safety plan include?",
        expectedQueryClass: "document_lookup",
        expectedDocumentSubstrings: ["PtSafetyPlan"],
        expectedContentTerms: ["safety", "plan"],
        topK: 8,
        expectTableEvidence: false,
      },
      results: [
        result({
          // Strict golden-eval aliases only accept "Patient Safety Plan" for PtSafetyPlan
          // (see scripts/lib/clinical-aliases.ts tiering note).
          title: "Patient Safety Plan Policy and Procedure (RKPG)",
          file_name: "Patient Safety Plan Policy and Procedure (RKPG).pdf",
          content: "A safety plan records agreed actions.",
        }),
      ],
      telemetry: { query_class: "document_lookup", retrieval_strategy: "text_fast_path" },
      latencyMs: 10,
    });
    const alcoholWithdrawal = evaluateGoldenRetrievalCase({
      testCase: {
        id: "ciwa-title",
        query: "What CIWA-Ar score threshold requires drug treatment in alcohol withdrawal?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["Alcohol withdrawal"],
        expectedContentTerms: ["alcohol", "withdrawal", ["ciwa", "score", "threshold"]],
        topK: 12,
        expectTableEvidence: false,
      },
      results: [
        result({
          // Document substring matching uses title/file/section path only (not body
          // content), so the fixture title must carry the pinned phrase.
          title: "Alcohol Withdrawal - Addiction, Toxicity and Withdrawal",
          file_name: "Alcohol Withdrawal - Addiction, Toxicity and Withdrawal.pdf",
          content: "Use the CIWA-Ar treatment table for alcohol withdrawal.",
        }),
      ],
      telemetry: { query_class: "table_threshold", retrieval_strategy: "text_fast_path" },
      latencyMs: 10,
    });

    expect(safetyPlan.failures).toEqual([]);
    expect(alcoholWithdrawal.failures).toEqual([]);
  });

  it("reports failed cases with top result summaries", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "case-1",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc", "withhold"],
        topK: 8,
        expectTableEvidence: true,
      },
      results: [result({ title: "Other Document", file_name: "Other.pdf", content: "No matching content." })],
      telemetry: { query_class: "document_lookup", retrieval_strategy: "text_fast_path" },
      latencyMs: 50,
    });
    const summary = summarizeGoldenRetrievalResults([evaluated]);

    expect(evaluated.failures).toEqual(
      expect.arrayContaining([
        "expected query class table_threshold, got document_lookup",
        "expected table evidence in top 5",
      ]),
    );
    expect(summary.failed_cases).toHaveLength(1);
    expect(summary.document_recall_at_5).toBe(0);
  });

  it("classifies the abbreviation golden cases as their declared query class (CI-14)", async () => {
    // The eval fails a case on query-class mismatch, so a golden case whose query does not
    // classify as its expectedQueryClass would pollute the baseline. Guard the abbreviation
    // case added for the CBC synonym expansion.
    const { classifyRagQuery } = await import("../src/lib/clinical-search");
    const cases = loadGoldenRetrievalCases("scripts/fixtures/rag-retrieval-golden.json");
    const abbreviationCases = cases.filter((testCase) => testCase.id === "clozapine-cbc-abbreviation-threshold");
    expect(abbreviationCases).toHaveLength(1);
    for (const testCase of abbreviationCases) {
      expect(classifyRagQuery(testCase.query).queryClass).toBe(testCase.expectedQueryClass);
    }
  });

  it("still classifies the deferred WCC clozapine query as table_threshold (CI-14)", async () => {
    // The clozapine-wcc-abbreviation-threshold golden case is excluded from the fixture
    // above because its withhold-action evidence doesn't yet rank top-5 (a retrieval gap,
    // tracked separately) — but routing/classification for this phrasing is correct and
    // already shipped. Keep asserting that directly so a future classifier regression is
    // still caught even though the live retrieval case is deferred.
    const { classifyRagQuery } = await import("../src/lib/clinical-search");
    expect(
      classifyRagQuery("What WCC (white cell count) or neutrophil threshold should withhold clozapine?").queryClass,
    ).toBe("table_threshold");
  });

  it("marks globally forced embedding cases for vector-layer failure checks", () => {
    const evaluated = evaluateGoldenRetrievalCase({
      testCase: {
        id: "case-1",
        query: "What ANC threshold should withhold clozapine?",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: ["ClozapinePresAdminMonitor"],
        expectedContentTerms: ["anc"],
        topK: 8,
        expectTableEvidence: false,
      },
      results: [result({ content: "ANC below 1.5 requires withholding clozapine." })],
      telemetry: {
        query_class: "table_threshold",
        retrieval_strategy: "text_fast_path",
        embedding_skipped: true,
        retrieval_layer_counts: {},
      },
      latencyMs: 50,
      globalForceEmbedding: true,
    });

    expect(evaluated.forceEmbedding).toBe(true);
    expect(evaluated.failures).toEqual(
      expect.arrayContaining([
        "forceEmbedding expected embedding to run",
        "forceEmbedding found no vector-layer candidates",
      ]),
    );
  });

  it("converts captured RAG eval cases into golden retrieval cases", () => {
    expect(
      capturedRagCaseToGoldenCase({
        id: "captured-case",
        question: "Which document covers clozapine monitoring?",
        category: "routine",
        expectedQueryClass: "document_lookup",
        supported: true,
        expectedFiles: ["CG.MHSP.ClozapinePresAdminMonitor.pdf"],
        allowedRoutes: ["extractive", "fast"],
        minCitations: 1,
        latencyTargetMs: 5000,
      }),
    ).toMatchObject({
      id: "captured-case",
      query: "Which document covers clozapine monitoring?",
      expectedQueryClass: "document_lookup",
      expectedDocumentSubstrings: ["CG.MHSP.ClozapinePresAdminMonitor.pdf"],
      expectedContentTerms: [],
      topK: 8,
    });
  });
});

describe("textContainsClinicalTerm word-boundary matching", () => {
  // Inputs mirror resultContentText output: lowercase, whitespace-collapsed, punctuation kept.
  it("preserves every whitespace-delimited match (superset guarantee)", () => {
    expect(textContainsClinicalTerm("a ciwa score of 10", "ciwa")).toBe(true);
    expect(textContainsClinicalTerm("full blood count monitoring", "full blood count")).toBe(true);
    expect(textContainsClinicalTerm("anc below 1.5 requires review", "1.5")).toBe(true);
  });

  it("matches punctuation-joined corpus tokens the whitespace matcher missed (canary #53 audit classes)", () => {
    expect(textContainsClinicalTerm("scores on the ciwa-ar scale", "ciwa")).toBe(true);
    expect(textContainsClinicalTerm("assessment and treatment, then review", "treatment")).toBe(true);
    expect(textContainsClinicalTerm("methadone (opioid substitution)", "opioid")).toBe(true);
    expect(textContainsClinicalTerm("risk of developing ptsd.[35]", "ptsd")).toBe(true);
    // Line-broken hyphenation from PDF extraction ("ciwa- ar") matches via the boundary run.
    expect(textContainsClinicalTerm("the (ciwa- ar) scale, revised", "ciwa")).toBe(true);
    // Multi-word terms tolerate punctuation as the internal separator too.
    expect(textContainsClinicalTerm("full-blood-count monitoring", "full blood count")).toBe(true);
  });

  it("still rejects substrings inside words (no false positives from the widened boundary)", () => {
    expect(textContainsClinicalTerm("managed over time with support", "ed")).toBe(false);
    expect(textContainsClinicalTerm("prescription of lithium", "script")).toBe(false);
    expect(textContainsClinicalTerm("intramuscularly administered", "im")).toBe(false);
  });
});

describe("parseArgs --allow-partial", () => {
  it("defaults allowPartial to false", () => {
    const args = parseArgs(["--mode", "quality"]);
    expect(args.allowPartial).toBe(false);
  });

  it("sets allowPartial to true when flag is present", () => {
    const args = parseArgs(["--allow-partial"]);
    expect(args.allowPartial).toBe(true);
  });
});

describe("resolveEvaluationCases", () => {
  const dummyCases = [
    {
      id: "case-1",
      query: "Clozapine ANC monitoring",
      expectedQueryClass: "table_threshold",
      expectedDocumentSubstrings: ["Clozapine"],
      expectedContentTerms: ["anc"],
      topK: 8,
      expectTableEvidence: false,
    },
    {
      id: "case-2",
      query: "Lithium level check",
      expectedQueryClass: "table_threshold",
      expectedDocumentSubstrings: ["Lithium"],
      expectedContentTerms: ["level"],
      topK: 8,
      expectTableEvidence: false,
    },
  ];

  it("returns all cases when selection is full", () => {
    const resolved = resolveEvaluationCases({ allCases: dummyCases });
    expect(resolved).toHaveLength(2);
  });

  it("throws when selection is empty", () => {
    expect(() => resolveEvaluationCases({ allCases: dummyCases, query: "non-existent query" })).toThrow(
      /No retrieval eval cases matched/,
    );
    expect(() => resolveEvaluationCases({ allCases: [] })).toThrow(/No retrieval eval cases matched/);
  });

  it("throws when cases are dropped by limit or query without --allow-partial", () => {
    expect(() => resolveEvaluationCases({ allCases: dummyCases, limit: 1, allowPartial: false })).toThrow(
      /without --allow-partial/,
    );
    expect(() => resolveEvaluationCases({ allCases: dummyCases, query: "Clozapine", allowPartial: false })).toThrow(
      /without --allow-partial/,
    );
  });

  it("permits running partial cases when allowPartial is true", () => {
    const limited = resolveEvaluationCases({ allCases: dummyCases, limit: 1, allowPartial: true });
    expect(limited).toHaveLength(1);
    expect(limited[0].id).toBe("case-1");

    const queried = resolveEvaluationCases({ allCases: dummyCases, query: "Lithium", allowPartial: true });
    expect(queried).toHaveLength(1);
    expect(queried[0].id).toBe("case-2");
  });
});

describe("resolveEvalConcurrency", () => {
  it("preserves the existing mode defaults when unset or empty", () => {
    expect(resolveEvalConcurrency({ mode: "quality" }, undefined)).toBe(5);
    expect(resolveEvalConcurrency({ mode: "combined" }, "")).toBe(5);
    expect(resolveEvalConcurrency({ mode: "latency" }, undefined)).toBe(1);
  });

  it("honours valid RAG_EVAL_CONCURRENCY overrides from 1 to 5 outside latency mode", () => {
    expect(resolveEvalConcurrency({ mode: "quality" }, "1")).toBe(1);
    expect(resolveEvalConcurrency({ mode: "quality" }, " 3 ")).toBe(3);
    expect(resolveEvalConcurrency({ mode: "combined" }, "5")).toBe(5);
    expect(resolveEvalConcurrency({ mode: "latency" }, "5")).toBe(1);
  });

  it("falls back to mode defaults on invalid or out-of-range values", () => {
    for (const invalid of ["0", "-1", "6", "2.5", "3abc", "abc"]) {
      expect(resolveEvalConcurrency({ mode: "quality" }, invalid)).toBe(5);
      expect(resolveEvalConcurrency({ mode: "latency" }, invalid)).toBe(1);
    }
  });
});

describe("evaluateGoldenRetrievalErrorCase", () => {
  it("records a failing rpc_error row without throwing", () => {
    const evaluated = evaluateGoldenRetrievalErrorCase({
      testCase: {
        id: "rpc-fail-case",
        query: "Clozapine monitoring",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: [],
        topK: 8,
        expectTableEvidence: false,
      },
      error: new Error("PGRST002\nCould not query the database for the schema cache"),
      latencyMs: 90_000,
    });

    expect(evaluated.retrievalStrategy).toBe("rpc_error");
    expect(evaluated.timedOut).toBe(false);
    expect(evaluated.latencyMs).toBe(90_000);
    expect(evaluated.latencyFailures).toEqual([]);
    expect(evaluated.failures[0]).toBe("rpc_error: PGRST002 Could not query the database for the schema cache");
    expect(summarizeGoldenRetrievalResults([evaluated]).failed_cases).toHaveLength(1);
  });

  it("also marks latencyFailures in latency mode and caps long error messages", () => {
    const evaluated = evaluateGoldenRetrievalErrorCase({
      testCase: {
        id: "rpc-fail-latency",
        query: "Lithium toxicity",
        expectedQueryClass: "table_threshold",
        expectedDocumentSubstrings: [],
        expectedContentTerms: [],
        topK: 8,
        expectTableEvidence: false,
      },
      error: "x".repeat(600),
      latencyMs: 12_345,
      mode: "latency",
    });

    expect(evaluated.failures[0]).toBe(`rpc_error: ${"x".repeat(500)}`);
    expect(evaluated.latencyFailures).toEqual([`rpc_error: ${"x".repeat(500)}`]);
    expect(summarizeGoldenRetrievalResults([evaluated]).latency_failed_cases).toHaveLength(1);
  });
});
