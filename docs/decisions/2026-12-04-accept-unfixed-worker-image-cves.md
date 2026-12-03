# Decision: Accept remaining unfixed worker-image Debian findings until 3 January 2027

- **Status:** decided 2026-12-04
- **Source:** `worker/native/README.md`, find "The 35 remaining HIGH and CRITICAL worker-image findings are accepted until 3 January 2027"

The owner accepted the remaining unfixed Debian advisories in `clinical-kb-worker:ci`, recorded as exact-match time-limited suppressions, until the base image ships a fix or the rows expire on 3 January 2027. The accepted set is 35 findings, including libexpat1 CVE-2026-137992 added after the #3951 rescan. The scanner already stops applying a row once Trivy reports a fixed version. This does not change the worker advisory window in `scripts/trivy-image-scan.mjs`.

If this summary and the source ever differ, the source wins.
