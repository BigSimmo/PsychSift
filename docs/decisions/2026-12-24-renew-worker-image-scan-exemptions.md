# Decision: Renew the 30 worker-image scan exemptions to 1 February 2027

- **Status:** decided 2026-12-24
- **Source:** the owner, in chat

The owner renewed the 30 accepted, unfixed Debian worker-image rows in `scripts/trivy-suppressions.json` from 3 January 2027 to 1 February 2027. This follows [the 4 December acceptance](2026-12-04-accept-unfixed-worker-image-cves.md) and adds no row. It does not change the accepted app-image `libc6` row, which still expires on 3 January 2027, or the worker advisory window in `scripts/trivy-image-scan.mjs`, which still ends on 2 January 2027.

If this summary and the source ever differ, the source wins.
