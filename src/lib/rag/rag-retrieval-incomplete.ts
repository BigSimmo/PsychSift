import { isStrongerGovernanceFallbackReasonCode } from "@/lib/rag/rag-fallback-reason";
import type { SearchTelemetry } from "@/lib/rag/rag-contracts";
import { retrievalHealthFromTelemetry } from "@/lib/search-retrieval-health";
import { isSupabaseApiKeyConfigurationError } from "@/lib/supabase/errors";
import type { RagAnswer } from "@/lib/types";

/**
 * What the reader is told when a search failed and nothing usable is left. It must never read as
 * "none found": a search that did not run is not evidence that no guidance exists.
 */
export const RETRIEVAL_COULD_NOT_CHECK_ANSWER =
  "This question could not be checked because the source search did not finish. That does not mean there is no guidance on it. Please try again.";

/** The database refused or timed out the last search the request had left, so there is nothing to answer from. */
export class RetrievalSearchFailedError extends Error {
  constructor(message?: string) {
    super(message ?? "Retrieval search failed");
    this.name = "RetrievalSearchFailedError";
  }
}

/** A wrong or missing database key is a set-up fault, not a failed search; it keeps its existing loud path. */
export function isUncheckableSearchFailure(error: unknown): boolean {
  return error instanceof RetrievalSearchFailedError && !isSupabaseApiKeyConfigurationError(error);
}

// The pipeline's own "none found" wording (`finalQualityGapAnswer` and the generation fallback).
const absenceClaim = /^no (?:current|relevant)\b.*\bwas found\.$|^i could not find enough indexed support\b/i;

function claimsNothingWasFound(answer: RagAnswer) {
  return absenceClaim.test(answer.answer.replaceAll("**", "").trim());
}

/**
 * Marks an answer built while any search had failed, and turns a "none found" into "could not
 * check". Call it on the finalized answer only: the quality gates write the "none found" text.
 *
 * An unsupported answer that found passages and then failed closed (unmatched numbers, conflicting
 * sources) keeps its own caution and its passages; only the flag is added.
 */
export function discloseIncompleteRetrieval(
  answer: RagAnswer,
  telemetry: Pick<SearchTelemetry, "hybrid_rpc_errors" | "query_embedding_failed">,
): RagAnswer {
  if (!retrievalHealthFromTelemetry(telemetry)) return answer;
  answer.retrievalIncomplete = true;
  const nothingUsable = answer.confidence === "unsupported" && !answer.sources.length;
  if (!nothingUsable && !claimsNothingWasFound(answer)) return answer;
  return Object.assign(answer, {
    answer: RETRIEVAL_COULD_NOT_CHECK_ANSWER,
    grounded: false,
    confidence: "unsupported",
    citations: [],
    answerSections: [],
    quoteCards: [],
    bestSource: null,
    // These each restate the absence ("No direct indexed evidence was found.").
    conflictsOrGaps: [],
    relevance: undefined,
    smartPanel: undefined,
    supportedClaims: undefined,
    evidenceAssessments: undefined,
    comparisonMatrix: undefined,
    comparisonEvaluationState: undefined,
    responseMode: "evidence_gap",
    fallbackReasonCode: isStrongerGovernanceFallbackReasonCode(answer.fallbackReasonCode)
      ? answer.fallbackReasonCode
      : "retrieval_degraded",
    routingReason: [answer.routingReason, "retrieval_incomplete"].filter(Boolean).join("; "),
  } satisfies Partial<RagAnswer>);
}

/** The refusal for a request whose last remaining search failed, so no evidence set ever existed. */
export function retrievalSearchFailedAnswer(args: { searchStartedAt: number; startedAt: number }): RagAnswer {
  return {
    answer: RETRIEVAL_COULD_NOT_CHECK_ANSWER,
    grounded: false,
    confidence: "unsupported",
    citations: [],
    sources: [],
    answerSections: [],
    modelUsed: null,
    routingMode: "unsupported",
    routingReason: "retrieval_incomplete",
    responseMode: "evidence_gap",
    fallbackReasonCode: "retrieval_degraded",
    retrievalIncomplete: true,
    latencyTimings: {
      search_latency_ms: Date.now() - args.searchStartedAt,
      generation_latency_ms: 0,
      total_latency_ms: Date.now() - args.startedAt,
    },
  };
}
