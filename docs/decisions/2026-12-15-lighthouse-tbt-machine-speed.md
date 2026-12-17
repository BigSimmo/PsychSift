# Decision: Lighthouse grades blocking time adjusted for machine speed

- **Status:** decided 2026-12-15
- **Source:** `docs/testing.md`, find "TBT is graded after adjusting for **machine speed**"

On 15 Dec 2026 the owner chose to have the Lighthouse budget adjust Total Blocking Time for the
measuring runner's CPU speed, because GitHub runners differ in speed and the same commit measured
about 1.8 times more blocking time on a slow runner than on a fast one. Each report and baseline row
records Lighthouse's `benchmarkIndex`, the grader scales the measured TBT to the baseline machine's
speed before applying the unchanged tolerance, and a missing `benchmarkIndex` fails closed. Only TBT
is adjusted.

If this summary and the source ever differ, the source wins.
