import { answerLacksAskedTopics } from "@/lib/rag/rag-claim-support";
import type { RagAnswer } from "@/lib/types";

export { askedTopicsCovered } from "@/lib/rag/rag-claim-support";

/**
 * Whether a finished fallback answer should point the reader to the source passages instead.
 *
 * The quoted passage can miss what the refused answer was about, such as when to withhold a
 * medicine. Point the reader to the passages then, rather than show an answer without it.
 *
 * `generatedAnswerTopics` is read from the raw model text, because a failed check can replace the
 * wording before it is refused, and is added to on each attempt, because a retry can leave out what
 * the first attempt had.
 */
export function fallbackNeedsSourceReview(
  query: string,
  generatedAnswerTopics: string[],
  fallbackAnswer: RagAnswer,
  citationCount: number,
) {
  const fallbackMissesQuestion =
    generatedAnswerTopics.length > 0 &&
    fallbackAnswer.grounded &&
    answerLacksAskedTopics(query, generatedAnswerTopics, fallbackAnswer);
  return (
    (fallbackMissesQuestion ||
      (fallbackAnswer.responseMode === "evidence_gap" &&
        /(?:claim_support_high_risk_gap|material_source_governance_gap)/.test(fallbackAnswer.routingReason ?? ""))) &&
    citationCount > 0
  );
}
