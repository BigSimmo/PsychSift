import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({ requireOpenAIEnv: () => {}, requireServerEnv: () => {} }));
vi.mock("@/lib/rag/rag", () => ({ searchChunksWithTelemetry: search }));
vi.mock("@/lib/rag/rag-eval-cases", () => ({ loadCapturedRagEvalCases: async () => [] }));
vi.mock("../scripts/eval-utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../scripts/eval-utils")>()),
  loadAdminClient: async () => ({
    from: () => ({ select: () => ({ in: async () => ({ count: 100, error: null }) }) }),
  }),
}));

import { convertArtifact } from "../scripts/build-ranking-snapshot";
import { incompleteRunReason } from "../scripts/compare-retrieval-eval";
import { main } from "../scripts/eval-retrieval";
import { buildCanaryTrendRow, renderCanaryTrendComment } from "../scripts/lib/eval-canary-trend.mjs";
import { analyzeFailureText } from "../scripts/productivity-core.mjs";

const abort = () => new Error("AbortError: This operation was aborted");
const found = { results: [], telemetry: { query_class: "document_lookup", search_total_latency_ms: 40 } };

let dir: string;
let log: string[];
const originalArgv = process.argv;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "eval-incomplete-"));
  log = [];
  const capture = (...parts: unknown[]) => void log.push(parts.join(" "));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});

afterEach(() => {
  process.argv = originalArgv;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  vi.restoreAllMocks();
  search.mockReset();
});

async function run(caseCount: number, ...flags: string[]) {
  const fixture = join(dir, "cases.json");
  const out = join(dir, "out.json");
  // No declared documents or content: an untested case must still not score as recalled.
  const cases = Array.from({ length: caseCount }, (_, index) => ({
    id: `case-${index + 1}`,
    query: `synthetic query ${index + 1}`,
    expectedQueryClass: "document_lookup",
  }));
  writeFileSync(fixture, JSON.stringify(cases));
  process.argv = ["node", "eval", "--fixture", fixture, "--owner-id", "synthetic", "--json-out", out, ...flags];
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  await main();
  return { exit, payload: JSON.parse(readFileSync(out, "utf8")) };
}

describe("golden retrieval eval when a case errors", () => {
  it("records the case as not tested, carries on, writes the report and exits non-zero", async () => {
    search.mockImplementation(async ({ query }: { query: string }) => {
      if (query === "synthetic query 2") throw abort();
      return found;
    });

    // Without --fail-on-threshold: an incomplete run must fail anyway.
    const { exit, payload } = await run(3);

    expect(exit).toHaveBeenCalledWith(1);
    expect(search).toHaveBeenCalledTimes(3);
    expect(payload.results.map((result: { id: string }) => result.id)).toEqual(["case-1", "case-2", "case-3"]);
    expect(payload.results[1]).toMatchObject({
      notTested: true,
      documentRecallAt5: 0,
      contentRecallAt5: 0,
      hitAtK: false,
      failures: expect.arrayContaining(["rpc_error: AbortError: This operation was aborted"]),
    });
    expect(payload.summary).toMatchObject({
      case_count: 3,
      not_tested_case_count: 1,
      not_tested_cases: ["case-2"],
      document_recall_at_5: 0.6667,
      content_recall_at_5: 0.6667,
      top_k_hit_rate: 0.6667,
      median_latency_ms: 40,
    });
    expect(incompleteRunReason(payload, "candidate")).toBe("candidate has 1 case(s) not tested (error)");
    expect(analyzeFailureText(log.join("\n")).category).toBe("incomplete-run");
    expect(() => convertArtifact({ results: Array(36).fill(payload.results[1]) })).toThrow(/incomplete/);
    const row = buildCanaryTrendRow({ golden: payload, quality: null });
    expect(renderCanaryTrendComment(row, "https://example.invalid/run")).toContain("INCOMPLETE, 1 not tested");
  });

  it("stops starting cases after consecutive errors and still lists every case", async () => {
    search.mockRejectedValue(abort());

    const { exit, payload } = await run(20, "--fail-on-threshold");

    expect(exit).toHaveBeenCalledWith(1);
    // Three to trip the stop, plus at most the ones already in flight at concurrency 5.
    expect(search.mock.calls.length).toBeLessThanOrEqual(7);
    expect(payload.results).toHaveLength(20);
    expect(payload.summary).toMatchObject({ not_tested_case_count: 20, document_recall_at_5: 0 });
    expect(payload.results[19].failures[0]).toContain("run stopped after 3 consecutive case errors");
  });

  it("resets the consecutive count after a case that completes", async () => {
    for (const ok of [false, false, true, false, false, true]) {
      if (ok) search.mockResolvedValueOnce(found);
      else search.mockRejectedValueOnce(abort());
    }

    // Latency mode is serial, so the order of outcomes is fixed.
    const { exit, payload } = await run(6, "--latency");

    expect(exit).toHaveBeenCalledWith(1);
    expect(search).toHaveBeenCalledTimes(6);
    expect(payload.summary.not_tested_case_count).toBe(4);
  });

  it("leaves a complete run passing", async () => {
    search.mockResolvedValue(found);

    const { exit, payload } = await run(2, "--fail-on-threshold");

    expect(exit).not.toHaveBeenCalled();
    expect(payload.summary.not_tested_case_count).toBe(0);
    expect(incompleteRunReason(payload, "baseline")).toBeNull();
  });
});
