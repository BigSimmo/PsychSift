/**
 * Provider-safe detail token for collapsed generation errors.
 *
 * Routing preserves the broad, stable `generation_quality_failed` category. This helper
 * retains only the underlying deterministic gate or incomplete-generation token for
 * telemetry, never raw provider or answer text.
 */
export function generationFailureDetailToken(error: unknown) {
  const message = (error instanceof Error ? error.message : typeof error === "string" ? error : "").toLowerCase();
  const gate = message.match(/quality gate failed: ([a-z0-9_]+)/);
  if (gate) return gate[1];
  const incomplete = message.match(/generation incomplete: ([a-z0-9_]+)/);
  if (incomplete) return incomplete[1];
  return null;
}

/** The stable, provider-safe category for a generation error, used in routing reasons. */
export function summarizeGenerationFailureReason(error: unknown) {
  const message = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  const normalized = message.toLowerCase();
  const sourceBackedRecovery = normalized.match(/\bsource_backed_extractive_recovery:([a-z0-9_]+)/);

  if (sourceBackedRecovery) return `source_backed_extractive_recovery_${sourceBackedRecovery[1]}`;
  if (!normalized) return "generation_failed";
  if (/\bprovider_source_gap\b/.test(normalized)) return "provider_source_gap";
  if (/\bmax_output_tokens\b/.test(normalized)) return "provider_incomplete_max_output_tokens";
  if (/\bincomplete\b/.test(normalized)) return "provider_incomplete";
  if (/\brate limit|rate_limited|429\b/.test(normalized)) return "provider_rate_limited";
  if (/\btimeout|timed out|deadline|aborted|etimedout\b/.test(normalized)) return "provider_timeout";
  if (/\bauthentication|api key|unauthori[sz]ed|401|403\b/.test(normalized)) return "provider_auth_failed";
  if (/\bvalidation|quality gate|schema|parse|json\b/.test(normalized)) return "generation_quality_failed";
  if (/\bopenai|provider|model\b/.test(normalized)) return "provider_generation_failed";
  return "generation_failed";
}
