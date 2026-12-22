/**
 * The scope for checking the COMMITTED clinical hazard register as of its own latest recorded date.
 *
 * Owner decision 2026-09-26: an expired review date blocks only a change that edits that entry or
 * touches a path it covers; any other expired entry warns. Owner approval 2026-12-23: the register's
 * own tests follow the same rule, because renewing some entries failed them for others that had
 * lapsed and were not re-reviewed.
 *
 * A unit test has no pull request to compare with, so the register's own dates decide: an entry
 * carrying the latest review date is one the latest edit reviewed, and is treated as edited, so it
 * still blocks if lapsed. Older entries are treated as untouched. The real comparison, with the
 * change's own diff and covered paths, stays with `npm run check:clinical-hazard-controls` in CI.
 * Only an expired review of an older entry warns: an expired drift exception, and every other
 * finding, still blocks.
 */
type Entry = { reviewedAt?: string };
type Register = Entry & { hazards?: Entry[]; assuranceDecisions?: Entry[] };

export function untouchedLapsedReviewsScope(register: Register, registerPath: string, asOf: string) {
  const beforeLatestReview = <T extends Entry>(entry: T): T =>
    entry.reviewedAt === asOf ? { ...entry, reviewedAt: "before the latest review" } : entry;
  const copies: Record<string, string> = {
    base: JSON.stringify({
      ...beforeLatestReview(register),
      hazards: (register.hazards ?? []).map(beforeLatestReview),
      assuranceDecisions: (register.assuranceDecisions ?? []).map(beforeLatestReview),
      // No baseline to match, so an expired drift exception never counts as untouched.
      driftExceptions: undefined,
    }),
    head: JSON.stringify(register),
  };
  return {
    mode: "pr" as const,
    touched: [registerPath],
    base: "base",
    head: "head",
    mergeBase: "base",
    read: (revision: string) => copies[revision] ?? null,
    notes: [],
  };
}
