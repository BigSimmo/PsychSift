# Decision: one issue with a count for failures on main

- **Status:** decided 2026-12-23
- **Source:** `docs/ci-operations.md`, find "a repeat failure raises a count"

On 23 Dec 2026 the owner chose "Yes, allow both" when asked "Allow two changes to how PsychSift's
automatic release checks work?"; this is the second of the two.

While the main-branch failure issue is open, a repeat of the same failure raises the count in the
issue instead of adding a comment. A comment is still posted when another check starts failing, and
on every red run whose failing checks could not be identified. No check, limit or permission
changed. A new fault inside a job that is already failing shows only in that job's run.

Reopening the last issue rather than opening a new one per red spell (owner decision of 26 Sept 2026,
recorded in the job itself) still stands. If this summary and the source ever differ, the source wins.
