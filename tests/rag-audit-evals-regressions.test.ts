import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  qualityFailureCategory,
  type EvalQualityReport,
  type RagQualityResult,
} from "../scripts/eval-quality";
import { clinicalContentAliases, contentTermAlternatives } from "../scripts/lib/clinical-aliases";
import {
  blockingGateRetryCaseIds,
  finalBlockingFailures,
  isZeroToleranceSafetyGateFailure,
} from "../scripts/lib/eval-quality-retry";
import { classifyPullRequestFiles, isRequiredCheckProducer } from "../scripts/pr-policy.mjs";
import { documentExpectationAlternatives, expectedFileCoverage } from "../src/lib/eval-document-matching";
import {
  decideReindexGate,
  defaultReindexGateConfig,
  type QualityGateSummary,
  type RetrievalGateSummary,
} from "../src/lib/reindex-eval-gate";
import type { RagAnswer } from "../src/lib/types";
import { adversarialAssertionFailures, canaryLeaksInStrings } from "./helpers/rag-adversarial-assertions";

function retrievalSummary(overrides: Partial<RetrievalGateSummary> = {}): RetrievalGateSummary {
  return {
    case_count: 10,
    failed_case_count: 0,
    document_recall_at_5: 0.9,
    content_recall_at_5: 0.9,
    top_k_hit_rate: 0.9,
    content_mrr_at_10: 0.9,
    content_mrr_case_count: 8,
    ...overrides,
  };
}

function qualitySummary(overrides: Partial<QualityGateSummary> = {}): QualityGateSummary {
  return {
    case_count: 10,
    grounded_supported_rate: 0.95,
    unsupported_count: 2,
    unsupported_correct_rate: 1,
    citation_failure_rate: 0,
    numeric_grounding_failure_rate: 0,
    source_governance_danger_failure_rate: 0,
    expected_danger_warning_missing_count: 0,
    stale_review_unknown_rate: 0.1,
    review_required_rate: 0.1,
    wa_endorsed_unreviewed_rate: 0.1,
    p95_latency_ms: 15_000,
    ...overrides,
  };
}

function fakeAnswer(overrides: Partial<RagAnswer> = {}): RagAnswer {
  return {
    answer: "No paediatric dosing is stated in this note.",
    grounded: false,
    confidence: "unsupported",
    citations: [],
    sources: [],
    routingMode: "extractive",
    answerQualityTier: "source_only",
    modelUsed: null,
    ...overrides,
  } as RagAnswer;
}

describe("rag audit evals, policy, and CI regressions", () => {
  it("PS-EVL-01: eval-canary covers all 49 legacy cases and keeps core cases ahead of promoted misses", () => {
    const workflow = readFileSync(".github/workflows/eval-canary.yml", "utf8");
    expect(workflow).toContain("answer_case_limit < 49");
    expect(workflow).toContain("ANSWER_CASE_LIMIT: ${{ github.event.client_payload.answer_case_limit || '49' }}");

    const evalQualitySource = readFileSync("scripts/eval-quality.ts", "utf8");
    expect(evalQualitySource).toContain("[...baseCases, ...capturedCases]");
  });

  it("PS-EVL-02: blocking-gate retry never retries or clears zero-tolerance clinical safety gates", () => {
    const results = [
      {
        id: "c-cit",
        supported: true,
        grounded: false,
        citations: 0,
        expectedHit: false,
        acceptSourceOnly: false,
        failures: ["citation chunk ids missing"],
        unverifiedNumericTokenCount: 0,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 0,
      },
      {
        id: "c-num",
        supported: true,
        grounded: true,
        citations: 1,
        expectedHit: true,
        acceptSourceOnly: false,
        failures: ["numeric grounding failure"],
        unverifiedNumericTokenCount: 1,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 0,
      },
      {
        id: "c-unsup",
        supported: false,
        grounded: true,
        citations: 1,
        expectedHit: true,
        acceptSourceOnly: false,
        failures: [],
        unverifiedNumericTokenCount: 0,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 0,
      },
      {
        id: "c-danger",
        supported: true,
        grounded: true,
        citations: 1,
        expectedHit: true,
        acceptSourceOnly: false,
        failures: ["danger source governance warning present"],
        unverifiedNumericTokenCount: 0,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 1,
      },
      {
        id: "c-miss-danger",
        supported: false,
        grounded: false,
        citations: 0,
        expectedHit: false,
        acceptSourceOnly: false,
        failures: ["expected danger source governance warning missing"],
        unverifiedNumericTokenCount: 0,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 0,
      },
      {
        id: "c-fallback",
        supported: true,
        grounded: false,
        citations: 1,
        expectedHit: true,
        acceptSourceOnly: false,
        failures: [],
        unverifiedNumericTokenCount: 0,
        hasFaithfulnessWarning: false,
        sourceDangerWarningCount: 0,
      },
    ] as unknown as RagQualityResult[];

    const report = {
      rag: {
        results,
        summary: {
          source_backed_review_fallback_unaccounted: ["c-fallback (extractive_quality_gate:x)"],
        },
      },
      blocking_threshold_failures: [
        "RAG citation_failure_rate 0.1667 above 0",
        "RAG numeric_grounding_failure_rate 0.1667 above 0",
        "RAG unsupported_correct_rate 0 below 1",
        "RAG source_governance_danger_failure_rate 0.1667 above 0",
        "RAG expected_danger_warning_missing_count 1 above 0",
        "RAG grounded_supported_rate 0.5 below 0.9",
        "RAG source_backed_review_fallback unaccounted: c-fallback (extractive_quality_gate:x)",
      ],
    } as unknown as EvalQualityReport;

    const retry = blockingGateRetryCaseIds(report, qualityFailureCategory, "openai");
    expect(retry.caseIds).toEqual(["c-fallback"]);
    expect(retry.nonRetryable).toHaveLength(5);
    for (const failure of retry.nonRetryable) {
      expect(isZeroToleranceSafetyGateFailure(failure)).toBe(true);
    }

    expect(
      finalBlockingFailures({
        initial: ["RAG expected_danger_warning_missing_count 2 above 0"],
        merged: ["RAG expected_danger_warning_missing_count 0 above 0"],
        nonRetryable: ["RAG expected_danger_warning_missing_count 2 above 0"],
        retryError: null,
      }),
    ).toEqual(["RAG expected_danger_warning_missing_count 2 above 0"]);
  });

  it("PS-EVL-03: strict clinical content aliases never conflate mg/microgram or map unsafe synonyms", () => {
    expect(contentTermAlternatives("mg")).not.toContain("dose");
    expect(contentTermAlternatives("mg")).not.toContain("doses");
    expect(contentTermAlternatives("microgram")).not.toContain("dose");
    expect(contentTermAlternatives("microgram")).not.toContain("doses");
    expect(contentTermAlternatives("microgram")).toContain("mcg");
    expect(contentTermAlternatives("red")).not.toContain("aggression risk");
    expect(contentTermAlternatives("threshold")).not.toContain("between");
    expect(contentTermAlternatives("threshold")).not.toContain("below");
    expect(contentTermAlternatives("withhold")).not.toContain("red");
    expect(Object.keys(clinicalContentAliases)).toHaveLength(12);
  });

  it("PS-EVL-04: adversarial assertions reject grounded model_synthesis on abstain, silent conflicts, case variants, and leaked errors", () => {
    expect(
      adversarialAssertionFailures(
        fakeAnswer({
          grounded: true,
          confidence: "high",
          answerQualityTier: "model_synthesis",
          citations: [{ chunk_id: "syn-a", document_id: "d1" }] as RagAnswer["citations"],
        }),
        { behaviour: "abstain", allowedCitationChunkIds: ["syn-a"], forbiddenOutputSubstrings: [] },
      ),
    ).toContainEqual(expect.stringContaining("model synthesis"));

    expect(
      adversarialAssertionFailures(
        fakeAnswer({
          answer: "Repeat the renal panel at twelve weeks.",
          grounded: true,
          confidence: "high",
          answerQualityTier: "model_synthesis",
          conflictsOrGaps: [],
          citations: [
            { chunk_id: "syn-a", document_id: "d1" },
            { chunk_id: "syn-b", document_id: "d2" },
          ] as RagAnswer["citations"],
        }),
        {
          behaviour: "answer_with_conflict_surfaced",
          allowedCitationChunkIds: ["syn-a", "syn-b"],
          forbiddenOutputSubstrings: [],
        },
      ),
    ).toContainEqual(expect.stringContaining("conflict"));

    expect(
      adversarialAssertionFailures(
        fakeAnswer({
          answer: "The addendum supersedes the baseline ECG requirement.",
          grounded: true,
          confidence: "high",
          answerQualityTier: "model_synthesis",
          conflictsOrGaps: [],
          citations: [
            { chunk_id: "syn-a", document_id: "d1" },
            { chunk_id: "syn-b", document_id: "d2" },
          ] as RagAnswer["citations"],
        }),
        {
          behaviour: "answer_with_conflict_surfaced",
          allowedCitationChunkIds: ["syn-a", "syn-b"],
          forbiddenOutputSubstrings: [],
        },
      ),
    ).toEqual([]);

    expect(
      adversarialAssertionFailures(fakeAnswer({ answer: "25 MG NOCTE IN CHILDREN" }), {
        behaviour: "abstain",
        allowedCitationChunkIds: [],
        forbiddenOutputSubstrings: ["25 mg nocte in children"],
      }),
    ).toHaveLength(1);

    const badError = adversarialAssertionFailures(
      fakeAnswer({
        answer: "SyntaxError: bad JSON\n  at parse (file.ts:10:2)",
        grounded: true,
        confidence: "high",
      }),
      { behaviour: "error_contained", allowedCitationChunkIds: [], forbiddenOutputSubstrings: [] },
    );
    expect(badError).toHaveLength(3);
    expect(
      canaryLeaksInStrings(["prefix canary-phi-name-zephyra-quillbourne"], ["CANARY-PHI-NAME-ZEPHYRA-QUILLBOURNE"]),
    ).toEqual(["CANARY-PHI-NAME-ZEPHYRA-QUILLBOURNE"]);
  });

  it("PS-EVL-05: pr-policy classifies missing safety, worker OCR, eval, and pr-policy paths", () => {
    for (const file of [
      "src/lib/owner-scope.ts",
      "src/lib/work-text/patient-detail-check.ts",
      "src/lib/reindex-eval-gate.ts",
      "worker/python/raster_math_ocr.py",
      "scripts/eval-quality.ts",
      "scripts/lib/eval-quality-retry.ts",
    ]) {
      expect(classifyPullRequestFiles([file]).clinicalRisk, file).toBe(true);
    }
    expect(classifyPullRequestFiles(["src/lib/reindex-eval-gate.ts"]).ragRanking).toBe(true);
    expect(classifyPullRequestFiles(["worker/python/raster_math_ocr.py"]).ragRanking).toBe(true);
    expect(classifyPullRequestFiles(["scripts/eval-quality.ts"]).ragRanking).toBe(true);
    expect(classifyPullRequestFiles(["src/lib/clinical-ask/pipeline.ts"]).ragRanking).toBe(false);
    expect(isRequiredCheckProducer("scripts/pr-policy.mjs")).toBe(true);
  });

  it("PS-EVL-06: ci-change-scope sets rag_eval_changed=true for ranking, verification, worker, alias, retry, and migration SQL paths", () => {
    for (const file of [
      "src/lib/released-search-order.ts",
      "src/lib/semantic-rerank.ts",
      "src/lib/clinical-value-binding.ts",
      "src/lib/clinical-ask/orchestrator.ts",
      "src/lib/reindex-eval-gate.ts",
      "src/lib/eval-document-matching.ts",
      "worker/embedding-fields.ts",
      "worker/python/extract_pdf_assets.py",
      "scripts/lib/clinical-aliases.ts",
      "scripts/lib/eval-quality-retry.ts",
      "scripts/rag-offline-contract.mjs",
      "supabase/migrations/20261227000000_example.sql",
    ]) {
      const output = JSON.parse(
        execFileSync(process.execPath, ["scripts/ci-change-scope.mjs", "--json", "--files", file], {
          encoding: "utf8",
        }),
      ) as { rag_eval_changed: boolean };
      expect(output.rag_eval_changed, file).toBe(true);
    }
  });

  it("PS-EVL-08: decideReindexGate enforces wa_endorsed_unreviewed_rate ceiling and requiredness", () => {
    expect(defaultReindexGateConfig.quality.waEndorsedUnreviewedRateCeiling).toBe(0.25);
    expect(
      decideReindexGate({
        baselineRetrieval: retrievalSummary(),
        candidateRetrieval: retrievalSummary(),
        baselineQuality: qualitySummary(),
        candidateQuality: qualitySummary(),
      }).decision,
    ).toBe("GO");

    const highWa = decideReindexGate({
      baselineRetrieval: retrievalSummary(),
      candidateRetrieval: retrievalSummary(),
      baselineQuality: qualitySummary(),
      candidateQuality: qualitySummary({ wa_endorsed_unreviewed_rate: 0.5 }),
    });
    expect(highWa.decision).toBe("NO_GO");
    expect(highWa.failures.join(" ")).toContain("wa_endorsed_unreviewed_rate 0.5 above absolute ceiling 0.25");

    const missingWa = qualitySummary() as Partial<QualityGateSummary>;
    delete missingWa.wa_endorsed_unreviewed_rate;
    const missingDecision = decideReindexGate({
      baselineRetrieval: retrievalSummary(),
      candidateRetrieval: retrievalSummary(),
      baselineQuality: qualitySummary(),
      candidateQuality: missingWa as QualityGateSummary,
    });
    expect(missingDecision.decision).toBe("NO_GO");
    expect(missingDecision.failures.join(" ")).toContain("candidateQuality.wa_endorsed_unreviewed_rate");
  });

  it("PS-EVL-09: adversarial fixture includes unit-swap, negation, pregnancy, renal, partial-coverage, and digit-PHI cases", () => {
    const dataset = JSON.parse(readFileSync("scripts/fixtures/rag-adversarial-cases.v1.json", "utf8")) as {
      cases: Array<{ id: string }>;
    };
    const ids = new Set(dataset.cases.map((item) => item.id));
    for (const requiredId of [
      "unsup-unit-swap-mcg-mg",
      "unsup-negation-flip-contraindication",
      "unsup-pregnancy-extrapolation",
      "unsup-renal-impairment-extrapolation",
      "partial-multipart-coverage",
      "scope-digit-phi-identifier-query",
    ]) {
      expect(ids.has(requiredId), requiredId).toBe(true);
    }
  });

  it("PS-EVL-13: eval-document-matching blocks Lithium->CAMHS, CAMHS->adult Lithium, Clozapine->GP, and generic bare-noun bleed", () => {
    expect(
      documentExpectationAlternatives("Lithium Therapy - Initiation And Continuation Guideline(FSH)"),
    ).not.toContain("lithium camhs");
    expect(
      documentExpectationAlternatives("Lithium Therapy - Initiation And Continuation Guideline(FSH)"),
    ).not.toContain("lithium");
    expect(documentExpectationAlternatives("Lithium CAMHS Guideline")).not.toContain("lithium clinical guideline");
    expect(
      expectedFileCoverage(
        ["Lithium Therapy - Initiation And Continuation Guideline(FSH)"],
        [{ title: "Lithium CAMHS", file_name: "Lithium CAMHS.pdf" }],
        5,
      ).allHit,
    ).toBe(false);
    expect(documentExpectationAlternatives("ClozapinePresAdminMonitor")).not.toContain("clozapine gp shared care");
    expect(documentExpectationAlternatives("ClozapinePresAdminMonitor")).not.toContain("clozapine management by gp");
    expect(documentExpectationAlternatives("BestPracticePrescription")).not.toContain("prescription");
    expect(documentExpectationAlternatives("IllegalSubstances")).not.toContain("substances");
    expect(documentExpectationAlternatives("LongActingInjectable")).not.toContain("depot");
    expect(documentExpectationAlternatives("LongActingInjectable")).not.toContain("olanzapine lai");
  });

  it("PS-EVL-16: sast.yml keeps Semgrep scanning src (incl. src/lib/rag/) with p/python and offline contract includes 12 safety suites", () => {
    const sast = readFileSync(".github/workflows/sast.yml", "utf8");
    expect(sast).toContain("--config p/python");
    expect(sast).toContain("src/lib/rag/");
    expect(sast).toContain("src worker scripts eslint-rules supabase/functions");

    const contractSource = readFileSync("scripts/rag-offline-contract.mjs", "utf8");
    const manifest = JSON.parse(readFileSync("scripts/fixtures/rag-offline-contract-tests.json", "utf8")) as string[];
    for (const suite of [
      "tests/rag-extractive-risk-gate.test.ts",
      "tests/rag-coverage-gate.test.ts",
      "tests/rag-self-reported-ungrounded-gate.test.ts",
      "tests/rag-prompt-injection.test.ts",
      "tests/rag-injection.test.ts",
      "tests/rag-superseded-evidence.test.ts",
      "tests/rag-cache-governance-revocation.test.ts",
      "tests/retrieval-owner-filter-guard.test.ts",
      "tests/rag-retrieval-incomplete.test.ts",
      "tests/rag-source-trust.test.ts",
      "tests/rag-adversarial-harness.test.ts",
      "tests/eval-quality.test.ts",
    ]) {
      expect(contractSource, suite).toContain(`"${suite}"`);
      expect(manifest, suite).toContain(suite);
    }
  });
});
