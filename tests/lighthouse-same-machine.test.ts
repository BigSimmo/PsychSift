import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  baselineFromRows,
  compareToLighthouseBudget,
  loadBudget,
  numericBreachConfirmationRuns,
} from "../scripts/check-lighthouse-budget.mjs";
import {
  SAME_MACHINE_SAMPLES,
  isSlowerMachine,
  median,
  parseSameMachineRun,
  runMachineSpeedRatio,
  sameMachineReportName,
} from "../scripts/lighthouse-same-machine.mjs";
import { LIGHTHOUSE_SAME_MACHINE_EXTRA_MS } from "../scripts/lighthouse-time-budget.mjs";

type Recorded = Record<string, number[]>;
const recorded = JSON.parse(
  readFileSync(path.join(process.cwd(), "tests/fixtures/lighthouse-machine-speed-2026-12-22.json"), "utf8"),
) as { baseline: Recorded; fast: Recorded; slow: Recorded };

const CHROME = "HeadlessChrome/160.0.0.0";

function row(run: string, [lcpMs, tbtMs, cls, fcpMs, benchmarkIndex]: number[], port = 4461) {
  const url = `http://localhost:${port}/${run.split("--")[0]}?pwa-dev=0`;
  return {
    run,
    url,
    requestedUrl: url,
    runtimeError: null as string | null,
    lcpMs,
    tbtMs,
    cls,
    fcpMs,
    benchmarkIndex,
    chromeVersion: CHROME,
  };
}
type Row = ReturnType<typeof row>;
const rowsOf = (set: Recorded) => Object.entries(set).map(([run, values]) => row(run, values));

const committed = loadBudget();
const budget = {
  enforce: true,
  routes: committed.routes,
  strategies: committed.strategies,
  tolerance: committed.tolerance,
  baseline: baselineFromRows(rowsOf(recorded.baseline)),
};

/** Three samples a side. `head` scales or shifts this change's numbers against the current site's. */
function samplesFor(runs: string[], head: (values: number[]) => number[] = (values) => values) {
  const jitter = [0.96, 1, 1.05];
  const sampled = (values: number[], factor: number) => [values[0], values[1] * factor, ...values.slice(2)];
  return runs.flatMap((run) =>
    jitter.flatMap((factor, index) => [
      row(`${run}--current-${index + 1}`, sampled(recorded.slow[run], factor), 4470),
      row(`${run}--head-${index + 1}`, sampled(head(recorded.slow[run]), jitter[2 - index])),
    ]),
  );
}
const grade = (rows: Row[], sameMachineSamples: Row[] = []) =>
  compareToLighthouseBudget(rows, budget, { sameMachineSamples });

describe("unchanged main, measured twice on 22 Dec 2026", () => {
  const slow = rowsOf(recorded.slow);
  const breached = numericBreachConfirmationRuns(slow, budget);

  it("passes on the fast machine and fails on the slow one when only the committed baseline decides", () => {
    expect(grade(rowsOf(recorded.fast)).status).toBe("ok");
    expect(breached).toContain("mobile-on-call");
    expect(breached).toContain("mobile-roster");
    expect(grade(slow).status).toBe("fail");
  });

  it("passes on the slow machine once the current site is measured beside it", () => {
    const result = grade(slow, samplesFor(breached));
    expect(result.status).toBe("ok");
    expect(result.cleared).toHaveLength(breached.length);
  });

  it("still fails a real slowdown on the slow machine", () => {
    // +40% blocking time, then +25% paint time, then a layout shift: one per graded metric.
    const changes: Array<(values: number[]) => number[]> = [
      ([lcp, tbt, ...rest]) => [lcp, tbt * 1.4, ...rest],
      ([lcp, ...rest]) => [lcp * 1.25, ...rest],
      ([lcp, tbt, cls, ...rest]) => [lcp, tbt, cls + 0.05, ...rest],
    ];
    for (const change of changes) {
      const others = samplesFor(breached.filter((run: string) => run !== "mobile-on-call"));
      const result = grade(slow, [...others, ...samplesFor(["mobile-on-call"], change)]);
      expect(result.status).toBe("fail");
      expect([...new Set(result.breaches.map((breach: { run: string }) => breach.run))]).toEqual(["mobile-on-call"]);
    }
  });

  it("still fails a page that is slow in a different way each time", () => {
    const samples = samplesFor(breached).map((entry) => {
      if (entry.run === "mobile-on-call--head-1") return { ...entry, lcpMs: 9000 };
      if (entry.run === "mobile-on-call--head-2") return { ...entry, tbtMs: 9000 };
      if (entry.run === "mobile-on-call--head-3") return { ...entry, cls: 0.9 };
      return entry;
    });
    const result = grade(slow, samples);
    expect(result.status).toBe("fail");
    expect([...new Set(result.breaches.map((breach: { run: string }) => breach.run))]).toEqual(["mobile-on-call"]);
  });

  it("clears only the cells that have their own samples", () => {
    const result = grade(slow, samplesFor(["mobile-on-call"]));
    expect(result.status).toBe("fail");
    expect(result.breaches.some((breach: { run: string }) => breach.run === "mobile-on-call")).toBe(false);
    expect(result.breaches.some((breach: { run: string }) => breach.run === "mobile-roster")).toBe(true);
  });
});

describe("when the committed baseline must still decide", () => {
  const run = "mobile-on-call";
  /** The slow run with every breach but one brought back to the baseline. */
  const oneBreach = (benchmarkShare = 1) =>
    rowsOf(recorded.slow).map((entry) =>
      entry.run === run
        ? { ...entry, benchmarkIndex: entry.benchmarkIndex * benchmarkShare }
        : {
            ...row(entry.run, recorded.baseline[entry.run]),
            benchmarkIndex: recorded.baseline[entry.run][4] * 0.8 * benchmarkShare,
          },
    );

  it("clears the complete set, so each refusal below has one cause", () => {
    expect(grade(oneBreach(), samplesFor([run])).status).toBe("ok");
  });

  it("ignores the samples on a machine of the baseline's own speed", () => {
    expect(grade(oneBreach(1.25), samplesFor([run])).status).toBe("fail");
  });

  const refusals: Array<[string, (samples: Row[]) => Row[]]> = [
    ["no samples", () => []],
    ["a missing sample of the current site", (samples) => samples.filter((entry) => !entry.run.endsWith("current-3"))],
    ["a missing sample of this change", (samples) => samples.filter((entry) => !entry.run.endsWith("head-3"))],
    ["an extra sample", (samples) => [...samples, { ...samples[0], run: `${run}--current-4` }]],
    [
      "a sample that lost a metric",
      (samples) => samples.map((entry, index) => (index === 0 ? { ...entry, tbtMs: Number.NaN } : entry)),
    ],
    [
      "a sample that was redirected",
      (samples) =>
        samples.map((entry, index) => (index === 0 ? { ...entry, url: "http://localhost:4470/login" } : entry)),
    ],
    [
      "a sample from another browser",
      (samples) =>
        samples.map((entry, index) => (index === 0 ? { ...entry, chromeVersion: "HeadlessChrome/161.0.0.0" } : entry)),
    ],
    [
      "a current site measured on another page",
      (samples) =>
        samples.map((entry) =>
          entry.run.includes("--current-")
            ? { ...entry, url: "http://localhost:4470/roster", requestedUrl: "http://localhost:4470/roster" }
            : entry,
        ),
    ],
  ];
  it.each(refusals)("keeps the breach with %s", (_label, change) => {
    expect(grade(oneBreach(), change(samplesFor([run]))).status).toBe("fail");
  });

  it("never lets samples stand in for a report the matrix is missing", () => {
    const result = grade(
      oneBreach().filter((entry) => entry.run !== run),
      samplesFor([run]),
    );
    expect(result.status).toBe("fail");
    expect(result.reason).toBe("evidence incomplete");
  });
});

describe("same-machine helpers", () => {
  it("round-trips report names and rejects anything else", () => {
    expect(parseSameMachineRun(sameMachineReportName("mobile-my-day", "current", 2).replace(".json", ""))).toEqual({
      run: "mobile-my-day",
      side: "current",
      sample: 2,
    });
    expect(parseSameMachineRun("mobile-my-day")).toBeNull();
    expect(parseSameMachineRun("mobile-my-day--other-1")).toBeNull();
  });

  it("takes the machine's speed from every cell, and has none if one is missing", () => {
    const rows = rowsOf(recorded.slow);
    expect(isSlowerMachine(runMachineSpeedRatio(rows, budget.baseline))).toBe(true);
    expect(isSlowerMachine(runMachineSpeedRatio(rowsOf(recorded.fast), budget.baseline))).toBe(false);
    expect(runMachineSpeedRatio([{ ...rows[0], benchmarkIndex: 0 }, ...rows.slice(1)], budget.baseline)).toBeNull();
    expect(isSlowerMachine(null)).toBe(false);
  });

  it("refuses a median of nothing or of a non-number", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
    expect(median([1, Number.NaN])).toBeNull();
  });
});

describe("the command and the CI job", () => {
  let directory = "";
  afterEach(() => directory && rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  it("uses the samples only when asked, and only from their own folder", () => {
    // A scratch copy of the scripts, so the frozen baseline is graded and not today's.
    directory = mkdtempSync(path.join(tmpdir(), "lighthouse-same-machine-"));
    mkdirSync(path.join(directory, "scripts"));
    for (const file of ["check-lighthouse-budget.mjs", "lighthouse-same-machine.mjs", "summarise-web-vitals.mjs"]) {
      copyFileSync(path.join(process.cwd(), "scripts", file), path.join(directory, "scripts", file));
    }
    writeFileSync(path.join(directory, "lighthouse-budget.json"), JSON.stringify(budget));
    const reports = path.join(directory, "lighthouse");
    mkdirSync(path.join(reports, "same-machine"), { recursive: true });
    const write = (folder: string, entry: Row) =>
      writeFileSync(
        path.join(folder, `${entry.run}.json`),
        JSON.stringify({
          requestedUrl: entry.requestedUrl,
          finalDisplayedUrl: entry.url,
          environment: { hostUserAgent: entry.chromeVersion, benchmarkIndex: entry.benchmarkIndex },
          categories: { performance: { score: 0.9 } },
          audits: {
            "largest-contentful-paint": { numericValue: entry.lcpMs },
            "total-blocking-time": { numericValue: entry.tbtMs },
            "cumulative-layout-shift": { numericValue: entry.cls },
            "first-contentful-paint": { numericValue: entry.fcpMs },
          },
        }),
      );
    const slow = rowsOf(recorded.slow);
    for (const entry of slow) write(reports, entry);
    for (const entry of samplesFor(numericBreachConfirmationRuns(slow, budget))) {
      write(path.join(reports, "same-machine"), entry);
    }
    const run = (...flags: string[]) =>
      execFileSync(process.execPath, ["scripts/check-lighthouse-budget.mjs", "--require-reports", ...flags], {
        cwd: directory,
        encoding: "utf8",
        env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
        stdio: "pipe",
      });
    expect(() => run()).toThrow(/outside tolerance/);
    expect(run("--same-machine")).toContain("matched the current site");
  });

  it("offers a current site to pull requests and the merge queue only", () => {
    const ci = readFileSync(path.join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
    const job = /\n  lighthouse-budget:\n[\s\S]*?\n  lighthouse-baseline-refresh:/.exec(ci)?.[0] ?? "";
    expect(job).toContain(
      "LIGHTHOUSE_COMPARE_CURRENT_SITE: ${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && 'true' || '' }}",
    );
    // Build 10, readiness 2, matrix 28, comparison, and 5 for grading and upload.
    const minutes = Number(/timeout-minutes: (\d+)/.exec(job)?.[1]);
    expect(minutes).toBeGreaterThanOrEqual(10 + 2 + 28 + LIGHTHOUSE_SAME_MACHINE_EXTRA_MS / 60_000 + 5);
    expect(ci.split("LIGHTHOUSE_COMPARE_CURRENT_SITE")).toHaveLength(2);
  });

  it("alternates the two sites and hands the raw samples to the grader", () => {
    const runner = readFileSync(path.join(process.cwd(), "scripts/run-lighthouse-budget.mjs"), "utf8");
    expect(runner).toContain("await sampleCurrentSite(headSamples.length);");
    expect(runner).toContain('...(update ? ["--update"] : ["--same-machine"])');
    expect(SAME_MACHINE_SAMPLES).toBe(3);
  });
});
