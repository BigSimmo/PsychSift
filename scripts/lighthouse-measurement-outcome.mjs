/**
 * lighthouse-measurement-outcome — decide whether a Lighthouse cell produced
 * gradeable evidence at all, and therefore whether one retry is warranted.
 *
 * Why this is its own module: `run-lighthouse-budget.mjs` executes its whole pipeline
 * at import time (it builds, serves and measures at the top level), so it cannot be
 * imported by a test. Putting the decision here keeps it unit-testable without the
 * source-text assertions this repo has been retiring.
 *
 * The distinction that matters:
 *
 *   - A measurement that never STARTED is not evidence of a regression. Lighthouse's
 *     own `NO_NAVSTART` runtime error means the navigation never began, and its own
 *     advice is to run again; ledger #147 recorded `/forms` doing exactly this while
 *     the live dispatch measured it fine.
 *   - A measurement that DID start and produced bad numbers is a real measurement.
 *     It is never retried — that would be the gate re-rolling the dice until green.
 *
 * This only decides whether to retry. It never decides whether a run passes: the
 * grader's `incompleteBudgetEvidence` still fails closed on a missing or unusable
 * report regardless of `enforce`, before and after any retry.
 *
 * Note the second failure shape, which the runner previously missed entirely:
 * Lighthouse exits 0 and writes a perfectly well-formed report whose only content is
 * a `runtimeError`. That file satisfies "a report exists" while carrying no metrics,
 * so an exit-code check alone leaves it unretried.
 */

/**
 * Why this cell produced no gradeable evidence, or `null` when it did.
 *
 * @param {number | null | undefined} exitCode Lighthouse's process exit code.
 * @param {string | null | undefined} reportText Raw contents of the report file, or
 *   `null`/`undefined` when no file was written.
 * @returns {string | null} A short human-readable reason, or `null` when the cell
 *   measured something real (including something real and slow).
 */
export function measurementFailureReason(exitCode, reportText) {
  if (reportText === null || reportText === undefined || reportText === "") {
    return typeof exitCode !== "number" || exitCode !== 0
      ? `lighthouse exited ${exitCode ?? "without a status"}`
      : "no report file was written";
  }

  let parsed;
  try {
    parsed = JSON.parse(reportText);
  } catch {
    return "report is not valid JSON";
  }

  const code = parsed?.runtimeError?.code;
  // Any runtimeError, not just NO_NAVSTART: `measuredRequestedPage` in
  // summarise-web-vitals.mjs already rejects every report carrying one, so each is a
  // cell that produced no comparable numbers.
  if (typeof code === "string" && code.length > 0) return `lighthouse runtimeError ${code}`;

  // Chrome can finish the audit, write a complete report, then fail to remove its
  // temporary profile on Windows with EPERM. The report is still the evidence: the
  // grader independently rejects missing metrics, runtime errors, wrong pages and
  // unverified browser identities. Do not discard that evidence based only on the
  // wrapper's cleanup exit status.
  return null;
}

/** Extra confirmation launches allowed when a confirmation produced no usable measurement. */
export const CONFIRMATION_EXTRA_ATTEMPTS = 2;

/**
 * Collect the two confirmation samples a numeric breach needs, retrying a
 * confirmation that produced no usable measurement at most `maxExtraAttempts` times.
 *
 * `attemptOnce(attempt)` performs one launch and resolves to one of:
 *   - `{ breached: boolean }` — a usable sample;
 *   - `{ unavailable: string }` — no usable evidence; retried while budget remains;
 *   - `{ stop: string }` — give up now (e.g. the suite deadline expired).
 *
 * Returns the samples (the initial breach first) and, when the set is incomplete,
 * why. A usable sample clears an earlier unavailable reason. Budgets are untouched:
 * an incomplete set still fails closed in the caller.
 *
 * @param {{ attemptOnce: (attempt: number) => Promise<{breached?: boolean, unavailable?: string, stop?: string}>,
 *   maxExtraAttempts?: number, onRetry?: (info: {attempt: number, reason: string, extraAttemptsUsed: number, maxExtraAttempts: number}) => void }} options
 * @returns {Promise<{ samples: boolean[], unavailable: string | null, attempts: number }>}
 */
export async function collectConfirmationSamples({
  attemptOnce,
  maxExtraAttempts = CONFIRMATION_EXTRA_ATTEMPTS,
  onRetry = () => {},
}) {
  const samples = [true];
  let unavailable = null;
  let attempt = 0;
  let extraAttemptsUsed = 0;
  while (samples.length < 3) {
    attempt += 1;
    const outcome = await attemptOnce(attempt);
    if (outcome.stop) {
      unavailable = outcome.stop;
      break;
    }
    if (typeof outcome.breached === "boolean") {
      unavailable = null;
      samples.push(outcome.breached);
      continue;
    }
    unavailable = outcome.unavailable ?? "confirmation unavailable";
    if (extraAttemptsUsed >= maxExtraAttempts) break;
    extraAttemptsUsed += 1;
    onRetry({ attempt, reason: unavailable, extraAttemptsUsed, maxExtraAttempts });
  }
  return { samples, unavailable, attempts: attempt };
}
