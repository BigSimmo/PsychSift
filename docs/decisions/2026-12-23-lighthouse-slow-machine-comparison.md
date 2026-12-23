# Decision: a slow runner's Lighthouse misses are checked against the current site

- **Status:** decided 2026-12-23
- **Source:** `docs/testing.md`, find "same-machine"

On 23 Dec 2026 the owner chose "Yes, allow both" when asked "Allow two changes to how PsychSift's
automatic release checks work?"; this is the first of the two. The required Lighthouse check was failing unchanged code on GitHub's slower
machines, because the straight-line speed correction chosen on 15 Dec 2026 is too small there.

When a pull request misses a limit on a machine well below the baseline's speed, the check also
builds the current site and measures both side by side in the same run, at the same limits. Missing
or incomplete evidence still fails, and normal-speed runs are unchanged. No limit, page or baseline
moved. On a slow machine this judges the change, not slow drift in the site itself, which only a
normal-speed run shows.

This adds to
[the 15 Dec machine-speed decision](2026-12-15-lighthouse-tbt-machine-speed.md) and does not replace
it. If this summary and the source ever differ, the source wins.
