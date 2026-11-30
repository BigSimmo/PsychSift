# Decision: Worker image scan findings stay advisory until 2 January 2027

- **Status:** proposed 2026-11-30 (pending owner merge confirmation)
- **Source:** `scripts/trivy-image-scan.mjs`, find "Extended from 2 Dec 2026 to 2 Jan 2027"

The prior worker advisory exemption for `#3741` expires on `2026-12-02T00:00:00Z`. Because the
upstream Debian findings in `clinical-kb-worker:ci` still have no upstream fixed package versions
and `docker-image.yml` is now surfaced in `daily-health-summary.mjs` for daily visibility, the
bounded worker advisory window is extended to `2027-01-02T00:00:00Z`. App image findings
(`clinical-kb-app:ci`), unassessed scans, and non-`main` branches still fail closed.

If this summary and the source ever differ, the source wins.
