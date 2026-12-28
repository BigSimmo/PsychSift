export const requiredOfflineContractTests = Object.freeze([
  "tests/rag-offline-contract.test.ts",
  "tests/rag-offline-answer.test.ts",
  "tests/rag-answer-fallback.test.ts",
  "tests/retrieval-selection.test.ts",
  "tests/citations.test.ts",
  "tests/smart-rag-api.test.ts",
  "tests/deep-memory.test.ts",
  "tests/deep-memory-transaction-sql.test.ts",
  "tests/retrieval-access-scope.test.ts",
  "tests/retrieval-hydration-scope.test.ts",
  "tests/answer-verification.test.ts",
  "tests/rag-routing.test.ts",
  "tests/cross-document-synthesis.test.ts",
  "tests/rag-comparison.test.ts",
  "tests/rag-claim-support.test.ts",
  "tests/answer-render-policy.test.ts",
  "tests/canonical-answer-table.test.ts",
  "tests/privacy.test.ts",
  "tests/private-rag-access.test.ts",
  "tests/upload-admission.test.ts",
  "tests/privacy-ui.test.ts",
  // Ledger #098: pins Supabase round-trip counts on the answer path so an added
  // round trip is a red gate rather than something a reviewer has to spot.
  "tests/rag-round-trip-budget.test.ts",
  // Ledger #098, search retrieval-core half: pins Supabase traffic through
  // `searchChunksWithTelemetry`, including zero retrieval traffic for a query
  // refused as adversarial before retrieval begins. Not an `/api/search`
  // endpoint budget — the route's auth, rate limiting, scope resolution,
  // enrichment and telemetry write are outside what this suite observes.
  "tests/search-round-trip-budget.test.ts",
  // Audit PS-EVL-16: include core safety, gate, injection, revocation, owner-filter,
  // adversarial harness, and eval-quality suites in the offline RAG contract.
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
]);

export function validateOfflineContractTests(suites) {
  const failures = [];
  if (!Array.isArray(suites) || suites.length === 0) {
    return ["contract suite list must be a non-empty array"];
  }
  if (!suites.every((suite) => typeof suite === "string" && suite.trim().length > 0)) {
    failures.push("contract suite list contains an invalid path");
  }
  if (new Set(suites).size !== suites.length) failures.push("contract suite list contains duplicates");
  for (const required of requiredOfflineContractTests) {
    if (!suites.includes(required)) failures.push(`missing required suite: ${required}`);
  }
  return failures;
}
