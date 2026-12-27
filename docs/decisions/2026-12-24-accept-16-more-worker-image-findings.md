# Decision: Accept 16 more unfixed worker-image findings and renew the app libc6 row to 1 February 2027

- **Status:** decided 2026-12-24
- **Source:** the owner, in chat

The owner accepted 16 more unfixed Debian worker-image findings until 1 February 2027: glibc (`libc-bin`, `libc6`), krb5 (four packages, three findings each) and `libsqlite3-0` (two findings). The owner also renewed the one accepted app-image `libc6` row from 3 January to 1 February 2027. This replaces the end date in [the 23 December app-image decision](2026-12-23-accept-unfixed-app-image-libc.md) and is separate from [the renewal of the first 30 worker rows](2026-12-24-renew-worker-image-scan-exemptions.md).

The rows are exact matches in `scripts/trivy-suppressions.json`. Each stops applying if Debian ships a fix or the installed version changes. The worker advisory window in `scripts/trivy-image-scan.mjs` still ends on 2 January 2027.

If this summary and the source ever differ, the source wins.
