# Decision: Accept the unfixed app-image libc6 finding until 3 January 2027

- **Status:** decided 2026-12-23; superseded by 2026-12-24-accept-16-more-worker-image-findings.md
- **Source:** `scripts/trivy-suppressions.json`, find "app-image libc6 finding accepted by owner on 23 December 2026"

The owner accepted CVE-2026-146838 in `libc6` `2.41-12+deb13u6` in `clinical-kb-app:ci` as one exact-match, time-limited suppression, because Debian has no fixed version and the finding failed the main-branch image scan, which stopped Railway deploying the worker. The row expires on 3 January 2027 and stops applying earlier if Trivy reports a fixed version or the installed version changes. It does not change the worker advisory window or the worker suppressions.

If this summary and the source ever differ, the source wins.
