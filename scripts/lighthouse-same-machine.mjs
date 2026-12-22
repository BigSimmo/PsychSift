/**
 * lighthouse-same-machine — grade a breached Lighthouse cell against the current site
 * measured on the same machine, when that machine is slower than the baseline's.
 *
 * Why: `check-lighthouse-budget.mjs` scales TBT to the baseline machine linearly, but
 * TBT only counts the part of each task beyond 50 ms, so it grows faster than the CPU
 * slows. On 22 Dec 2026 unchanged `main` was measured twice in the same hour. The fast
 * machine (benchmarkIndex about 2780, run 51157006725) passed every cell. The slow one
 * (about 2120, run 51157023999) breached on six cells after scaling, for example
 * `mobile-on-call` at 1353 ms raw and 1065 ms scaled against a 795 ms baseline. No
 * application change could have turned that run green.
 *
 * What stays the same: the committed baseline is graded first, and a cell that is within
 * it passes without any of this. The tolerances are the committed ones. What changes is
 * only the comparator for a cell that already breached, and only on a slower machine:
 * the median of three samples of this change against the median of three samples of the
 * current site, taken alternately on that machine. Every graded metric must be within
 * tolerance, not just the one that breached, and no two samples of this change may be out of
 * tolerance, so a page that is slow in a different way each time cannot pass on its medians.
 *
 * Limit: on a slower machine this judges the change, not the total. If the current site has
 * itself drifted, only a run on a machine of normal speed shows it.
 *
 * Anything missing or unusual leaves the breach standing. These functions are pure so the
 * grader recomputes the decision from the raw reports; it never trusts a recorded verdict.
 */

/** Samples needed on each side. Three gives a median that one odd sample cannot move. */
export const SAME_MACHINE_SAMPLES = 3;

/** Extra launches allowed across all current-site samples of one cell. */
export const SAME_MACHINE_EXTRA_ATTEMPTS = 2;

/**
 * Below this share of the baseline machine's speed, the committed numbers are not a fair
 * comparison. On 22 Dec 2026 the fast run measured 1.01 to 1.05 of the baseline's speed per
 * cell, and the slow run of the same unchanged code about 0.78.
 */
export const SLOWER_MACHINE_RATIO = 0.95;

/** Subdirectory of the report directory that holds the paired samples. */
export const SAME_MACHINE_DIRECTORY = "same-machine";

export function sameMachineReportName(run, side, sample) {
  return `${run}--${side}-${sample}.json`;
}

/** Undo `sameMachineReportName` on a report's run name (no extension). Null when it is not one. */
export function parseSameMachineRun(name) {
  const match = /^(.+)--(head|current)-([1-9]\d*)$/.exec(name ?? "");
  return match ? { run: match[1], side: match[2], sample: Number(match[3]) } : null;
}

export function median(values) {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => !Number.isFinite(value))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * This machine's speed as a share of the baseline machine's: the median over every
 * measured cell, so one cell with a disturbed benchmark cannot decide it. Null when any
 * cell has no valid pair of benchmark numbers.
 */
export function runMachineSpeedRatio(rows, baseline) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return median(
    rows.map((row) => {
      const current = row?.benchmarkIndex;
      const before = baseline?.[row?.run]?.benchmarkIndex;
      return current > 0 && before > 0 ? current / before : Number.NaN;
    }),
  );
}

export function isSlowerMachine(ratio) {
  return typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 && ratio < SLOWER_MACHINE_RATIO;
}

/** Path and query only: the two servers necessarily differ in port. */
function pageOf(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Decide one breached cell from its paired samples.
 *
 * @param {object} options
 * @param {string} options.run the breached cell
 * @param {object[]} options.headRows samples of this change
 * @param {object[]} options.currentRows samples of the current site
 * @param {string[]} options.metrics every graded metric
 * @param {string | null} options.chromeVersion the browser the whole matrix used
 * @param {(row: object) => boolean} options.isUsable whether a report measured its page
 * @param {(row: object, before: object) => object[]} options.grade the budget's own grader
 * @returns {{ cleared: boolean, reason: string }}
 */
export function sameMachineDecision({ run, headRows, currentRows, metrics, chromeVersion, isUsable, grade }) {
  const refuse = (reason) => ({ cleared: false, reason });
  if (!Array.isArray(metrics) || metrics.length === 0) return refuse("no graded metrics");

  const sides = [
    ["this change", headRows ?? []],
    ["the current site", currentRows ?? []],
  ];
  for (const [label, rows] of sides) {
    if (rows.length !== SAME_MACHINE_SAMPLES) {
      return refuse(`${rows.length} of ${SAME_MACHINE_SAMPLES} samples of ${label}`);
    }
    for (const row of rows) {
      if (!isUsable(row) || metrics.some((metric) => !Number.isFinite(row[metric]) || row[metric] < 0)) {
        return refuse(`an unusable sample of ${label}`);
      }
      if (!chromeVersion || row.chromeVersion !== chromeVersion) {
        return refuse(`a sample of ${label} used a different browser`);
      }
    }
  }
  const pages = new Set([...headRows, ...currentRows].map((row) => pageOf(row.requestedUrl)));
  if (pages.size !== 1 || pages.has(null)) return refuse("the samples are not of the same page");

  // No benchmarkIndex on either side: both were measured on this machine, so the raw
  // numbers are compared and nothing is scaled.
  const medians = (rows) =>
    Object.fromEntries(metrics.map((metric) => [metric, median(rows.map((row) => row[metric]))]));
  const head = medians(headRows);
  const current = medians(currentRows);
  const breaches = grade({ run, ...head }, current);
  if (breaches.length > 0) {
    return refuse(
      `slower than the current site on this machine: ${breaches.map((breach) => breach.reason).join("; ")}`,
    );
  }
  const slowSamples = headRows.filter((row) => {
    const sample = Object.fromEntries(metrics.map((metric) => [metric, row[metric]]));
    return grade({ run, ...sample }, current).length > 0;
  }).length;
  if (slowSamples >= 2) {
    return refuse(
      `${slowSamples} of ${SAME_MACHINE_SAMPLES} samples were slower than the current site on this machine`,
    );
  }
  const shown = metrics.map((metric) => {
    const digits = metric === "cls" ? 3 : 0;
    return `${metric} ${head[metric].toFixed(digits)} vs ${current[metric].toFixed(digits)}`;
  });
  return { cleared: true, reason: `matches the current site on this machine (${shown.join(", ")})` };
}
