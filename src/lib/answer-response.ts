import { projectClientSafetyWarning, toClientAnswerPayload } from "@/lib/answer-client-payload";
import { extractSafetyFindings } from "@/lib/clinical-safety";
import {
  hasDangerSourceGovernanceWarning,
  sourceGovernanceRefusalAnswer,
  sourceGovernanceWarnings,
} from "@/lib/source-governance";
import type { RagAnswer } from "@/lib/types";
import { guidanceDifferenceNoteForAnswer } from "@/lib/rag/guidance-difference-note";
import { carryRagProgrammeTelemetry } from "@/lib/rag/rag-programme-telemetry";
import {
  classifyRagFallbackReason,
  isStrongerGovernanceFallbackReasonCode,
  normalizeRagFallbackReasonCode,
  publicDegradedReason,
} from "@/lib/rag/rag-fallback-reason";

/** Owner-signed WA versus national note; absent unless a signed-off WA chunk directly supports the answer. */
function withGuidanceDifference(answer: RagAnswer) {
  const guidanceDifference = guidanceDifferenceNoteForAnswer(answer);
  return guidanceDifference ? { guidanceDifference } : {};
}

function answerFallbackReasonCode(
  answer?: Pick<
    RagAnswer,
    "fallbackReasonCode" | "fallbackReason" | "routingReason" | "degradedMode" | "answerQualityTier"
  >,
) {
  if (!answer) return null;
  if (answer.fallbackReasonCode != null) return normalizeRagFallbackReasonCode(answer.fallbackReasonCode) ?? "unknown";
  const active = answer.degradedMode?.active === true || answer.answerQualityTier === "source_only";
  if (!active && !answer.fallbackReason && !answer.routingReason) return null;
  const code = classifyRagFallbackReason({
    routingReason: [answer.fallbackReason, answer.degradedMode?.reason, answer.routingReason]
      .filter(Boolean)
      .join("; "),
  });
  return code === "unknown" && !active && !answer.fallbackReason ? null : code;
}

export function answerDegradedModeSignal(
  answer?: Pick<
    RagAnswer,
    "fallbackReasonCode" | "degradedMode" | "answerQualityTier" | "fallbackReason" | "routingReason"
  > &
    Partial<Pick<RagAnswer, "sources">>,
) {
  const fallbackReasonCode = answerFallbackReasonCode(answer);
  const active =
    answer?.degradedMode?.active === true ||
    answer?.answerQualityTier === "source_only" ||
    answer?.fallbackReasonCode != null;
  return {
    active,
    reason: active ? publicDegradedReason(fallbackReasonCode ?? "unknown", answer?.sources?.length ?? 0) : null,
  };
}

/** Apply the shared browser-boundary source-governance contract. */
export function buildGovernedAnswerClientResponse(answer: RagAnswer) {
  const safetyWarnings = extractSafetyFindings(answer)
    .map(projectClientSafetyWarning)
    .filter((warning): warning is NonNullable<typeof warning> => Boolean(warning));
  const warnings = sourceGovernanceWarnings({
    results: answer.sources ?? [],
    relevance: answer.relevance ?? answer.smartPanel?.relevance ?? null,
  });
  const hasDangerWarning = hasDangerSourceGovernanceWarning(warnings);
  // Audit RAG-B-01 & VER-PSA-06: refuse whenever a danger warning exists unless the answer is
  // already marked BOTH `grounded === false` AND `confidence === "unsupported"`. Never exempt a
  // supported or grounded answer solely because `responseMode === "evidence_gap"`.
  const shouldRefuse = hasDangerWarning && (answer.confidence !== "unsupported" || answer.grounded === true);

  if (shouldRefuse) {
    const routingReason = [answer.routingReason, "source_governance_refusal"].filter(Boolean).join("; ");
    const telemetryAnswer = carryRagProgrammeTelemetry(answer, {
      ...answer,
      answer: sourceGovernanceRefusalAnswer,
      grounded: false,
      confidence: "unsupported",
      citations: [],
      sources: [],
      responseMode: "evidence_gap",
      fallbackReasonCode: "source_governance_block",
      fallbackReason: "source_governance_refusal",
      routingReason,
    } satisfies RagAnswer);

    return {
      refused: true as const,
      warnings,
      telemetryAnswer,
      payload: {
        answer: sourceGovernanceRefusalAnswer,
        grounded: false as const,
        confidence: "unsupported" as const,
        citations: [],
        sources: [],
        fallbackReasonCode: "source_governance_block" as const,
        degradedMode: answerDegradedModeSignal({
          fallbackReasonCode: "source_governance_block",
          answerQualityTier: "source_only",
        }),
        retrievalGateBlocked:
          answer.retrievalGateBlocked === true || answer.retrievalDiagnostics?.gateStatus === "blocked",
        ...(answer.retrievalIncomplete === true ? { retrievalIncomplete: true } : {}),
        authorityTrustCapRequired: true,
        sourceGovernanceWarnings: warnings,
        safetyWarnings: [],
      },
    };
  }

  const fallbackReasonCode = answerFallbackReasonCode(answer);
  const clientPayload = toClientAnswerPayload({
    ...answer,
    ...(hasDangerWarning ? { quoteCards: [] } : {}),
    fallbackReasonCode,
  });
  return {
    refused: false as const,
    warnings,
    telemetryAnswer: answer,
    payload: {
      ...clientPayload,
      ...withGuidanceDifference(answer),
      fallbackReasonCode,
      degradedMode: answerDegradedModeSignal({ ...answer, fallbackReasonCode }),
      sourceGovernanceWarnings: warnings,
      safetyWarnings,
    },
  };
}

/** Apply the governed browser contract while preserving explicit demo/degraded state. */
export function buildGovernedDemoAnswerClientResponse(answer: RagAnswer, fallbackReason?: string) {
  const demoFallbackCode = fallbackReason
    ? classifyRagFallbackReason({ routingReason: fallbackReason })
    : answerFallbackReasonCode(answer);
  const governedResponse = buildGovernedAnswerClientResponse(answer);
  const governedCode = answerFallbackReasonCode(answer);
  const preserveGovernanceCode = governedResponse.refused || isStrongerGovernanceFallbackReasonCode(governedCode);
  const fallbackReasonCode = preserveGovernanceCode ? governedResponse.payload.fallbackReasonCode : demoFallbackCode;
  return {
    ...governedResponse.payload,
    demoMode: true as const,
    ...(fallbackReason
      ? {
          fallbackReasonCode,
          degradedMode: {
            active: true,
            reason: publicDegradedReason(
              fallbackReasonCode ?? "unknown",
              governedResponse.payload.sources?.length ?? 0,
            ),
          },
        }
      : {}),
    ...(fallbackReason ? { fallbackMode: "non_production_demo" as const } : {}),
  };
}

/** Shared direct empty-scope owner used by both JSON and SSE answer routes. */
export function buildGovernedEmptyScopeAnswerClientResponse(answer: string) {
  return buildGovernedAnswerClientResponse({
    answer,
    grounded: false,
    confidence: "unsupported",
    citations: [],
    sources: [],
    routingMode: "unsupported",
    routingReason: "retrieval_miss; no_candidates",
    fallbackReasonCode: "no_candidates",
    fallbackReason: "retrieval_miss",
    answerQualityTier: "source_only",
    responseMode: "evidence_gap",
  });
}
