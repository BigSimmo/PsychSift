export type EvalCaseStatus = "PASS" | "FAIL" | "UNKNOWN";

export type EvalCaseResult = {
  id: string;
  status: EvalCaseStatus;
  latencyMs?: number;
  failures?: string[];
  domain?: "answer" | "retrieval" | "quality";
};

export type CanaryDomainSummary = {
  case_count: number;
  passed_count?: number;
  failed_count?: number;
  failed_cases?: Array<{ id: string; failures?: string[]; latencyMs?: number }>;
  passed_cases?: Array<{ id: string; latencyMs?: number }>;
  cases?: EvalCaseResult[];
};

export type CanaryEvalReport = {
  runId?: string;
  timestamp?: string;
  overallPassed?: boolean;
  rag?: {
    summary?: CanaryDomainSummary;
    cases?: EvalCaseResult[];
  };
  retrieval?: {
    summary?: CanaryDomainSummary;
    cases?: EvalCaseResult[];
  };
  cases?: EvalCaseResult[];
};

/**
 * Formats a single eval case line with status, latency, and failure details.
 */
export function formatCaseLine(item: EvalCaseResult): string {
  const statusTag = `[${item.status}]`;
  const latencyPart = item.latencyMs !== undefined ? ` (${item.latencyMs}ms)` : "";
  const failuresPart =
    item.status === "FAIL" && item.failures && item.failures.length > 0 ? `: ${item.failures.join("; ")}` : "";

  return `- ${statusTag} \`${item.id}\`${latencyPart}${failuresPart}`;
}

/**
 * Formats an array of case results into a markdown list breakdown.
 */
export function formatCaseBreakdown(cases: EvalCaseResult[]): string[] {
  if (cases.length === 0) {
    return ["No individual cases recorded."];
  }
  return cases.map(formatCaseLine);
}

/**
 * Extracts normalized EvalCaseResults from a domain summary.
 */
export function extractDomainCases(summary?: CanaryDomainSummary): EvalCaseResult[] {
  if (!summary) return [];

  const results: EvalCaseResult[] = summary.cases?.length
    ? [...summary.cases]
    : [
        ...(summary.passed_cases ?? []).map((item) => ({ ...item, status: "PASS" as const })),
        ...(summary.failed_cases ?? []).map((item) => ({ ...item, status: "FAIL" as const })),
      ];
  const known = calculateCaseMetrics(results);
  // The retrieval producer supplies a complete failure-only list. Without that
  // list or explicit counts, a missing outcome provides no evidence of a pass.
  const failureOnly =
    !summary.cases?.length &&
    summary.failed_cases !== undefined &&
    summary.passed_cases === undefined &&
    summary.failed_count === undefined &&
    summary.passed_count === undefined;
  const passed = failureOnly ? summary.case_count - known.failed : (summary.passed_count ?? known.passed);
  const failed = summary.failed_count ?? known.failed;

  for (const [status, missing] of [
    ["FAIL", failed - known.failed],
    ["PASS", passed - known.passed],
    ["UNKNOWN", summary.case_count],
  ] as const) {
    for (let index = 1; index <= missing && results.length < summary.case_count; index++) {
      results.push({ id: `unnamed-${status.toLowerCase()}-${index}`, status });
    }
  }

  return results;
}

/**
 * Calculates summary metrics across a collection of cases.
 */
export function calculateCaseMetrics(cases: EvalCaseResult[]) {
  const total = cases.length;
  const passed = cases.filter((c) => c.status === "PASS").length;
  const failed = cases.filter((c) => c.status === "FAIL").length;

  const latencies = cases
    .map((c) => c.latencyMs)
    .filter((ms): ms is number => typeof ms === "number" && Number.isFinite(ms))
    .sort((a, b) => a - b);

  const avgLatencyMs =
    latencies.length > 0 ? Math.round(latencies.reduce((sum, val) => sum + val, 0) / latencies.length) : null;

  const p95Index = Math.floor(latencies.length * 0.95);
  const p95LatencyMs = latencies.length > 0 ? latencies[Math.min(p95Index, latencies.length - 1)] : null;

  return {
    total,
    passed,
    failed,
    unknown: total - passed - failed,
    avgLatencyMs,
    p95LatencyMs,
  };
}

/**
 * Renders the full case-by-case canary breakdown report.
 */
export function renderCanaryReleaseReport(report: CanaryEvalReport | null | undefined): string {
  const lines: string[] = ["## Eval Canary: Case-by-Case Breakdown", ""];

  if (!report) {
    lines.push("No canary evaluation report available to display.");
    return lines.join("\n") + "\n";
  }

  const ragCases = report.rag?.summary
    ? extractDomainCases({ ...report.rag.summary, cases: report.rag.cases ?? report.rag.summary.cases })
    : (report.rag?.cases ?? []);
  const retrievalCases = report.retrieval?.summary
    ? extractDomainCases({
        ...report.retrieval.summary,
        cases: report.retrieval.cases ?? report.retrieval.summary.cases,
      })
    : (report.retrieval?.cases ?? []);
  const directCases = report.cases ?? [];

  const allCases = [...directCases, ...ragCases, ...retrievalCases];
  const metrics = calculateCaseMetrics(allCases);

  const unknown = metrics.unknown > 0 ? `, ${metrics.unknown} unknown` : "";
  lines.push(`Overall Summary: ${metrics.passed}/${metrics.total} passed (${metrics.failed} failed${unknown}).`);
  if (metrics.avgLatencyMs !== null) {
    lines.push(
      `Latency: avg ${metrics.avgLatencyMs}ms${metrics.p95LatencyMs !== null ? `, p95 ${metrics.p95LatencyMs}ms` : ""}.`,
    );
  }
  lines.push("");

  if (ragCases.length > 0) {
    const ragMetrics = calculateCaseMetrics(ragCases);
    lines.push(`### Answer Quality Cases (${ragMetrics.passed}/${ragMetrics.total} passed)`);
    lines.push("");
    lines.push(...formatCaseBreakdown(ragCases));
    lines.push("");
  }

  if (retrievalCases.length > 0) {
    const retMetrics = calculateCaseMetrics(retrievalCases);
    lines.push(`### Retrieval Cases (${retMetrics.passed}/${retMetrics.total} passed)`);
    lines.push("");
    lines.push(...formatCaseBreakdown(retrievalCases));
    lines.push("");
  }

  if (directCases.length > 0 && ragCases.length === 0 && retrievalCases.length === 0) {
    lines.push("### Evaluation Cases");
    lines.push("");
    lines.push(...formatCaseBreakdown(directCases));
    lines.push("");
  }

  return lines.join("\n") + "\n";
}

function main() {
  console.log("Eval reporter loaded.");
}

if (process.argv[1]?.endsWith("eval-reporter.ts")) {
  main();
}
