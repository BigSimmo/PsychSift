import type { SearchTelemetry } from "@/lib/rag/rag-contracts";

/**
 * Starts a retrieval lane early with its own scratch telemetry, so a lane whose result is later
 * discarded (an earlier fast path returned) cannot mark the search degraded or change its telemetry.
 */
export function startSpeculativeRetrieval<T>(run: (laneTelemetry: SearchTelemetry) => Promise<T>) {
  const laneTelemetry = {} as SearchTelemetry;
  const startedAt = Date.now();
  let settledAt: number | null = null;
  const promise = run(laneTelemetry).finally(() => {
    settledAt = Date.now();
  });
  // Consumed later or deliberately discarded; either way a rejection must not go unhandled.
  promise.catch(() => undefined);
  return {
    promise,
    telemetry: laneTelemetry,
    durationMs: () => (settledAt ?? Date.now()) - startedAt,
  };
}

/** Copies the only fields the candidate-source lanes write into the request's telemetry. */
export function mergeSpeculativeLaneTelemetry(telemetry: SearchTelemetry, laneTelemetry: SearchTelemetry) {
  if (laneTelemetry.hybrid_rpc_errors) {
    telemetry.hybrid_rpc_errors = { ...(telemetry.hybrid_rpc_errors ?? {}), ...laneTelemetry.hybrid_rpc_errors };
  }
  if (laneTelemetry.text_variant_rpc_calls) {
    telemetry.text_variant_rpc_calls = {
      ...(telemetry.text_variant_rpc_calls ?? {}),
      ...laneTelemetry.text_variant_rpc_calls,
    };
  }
  if (laneTelemetry.text_variant_early_exit) telemetry.text_variant_early_exit = true;
}
