# Decision: Accept remaining unfixed worker-image Debian findings until 3 January 2027

- **Status:** decided 2026-12-04; superseded by 2026-12-24-renew-worker-image-scan-exemptions.md
- **Source:** `worker/native/README.md`, find "The 28 remaining HIGH and CRITICAL worker-image findings are accepted until 3 January 2027"

The owner accepted the remaining unfixed Debian advisories in `clinical-kb-worker:ci`, recorded as exact-match time-limited suppressions, until the base image ships a fix or the rows expire on 3 January 2027. The accepted set is the findings still present in the worker image, including libexpat1 CVE-2026-137992 added after the #3951 rescan; the count in the source table is the authority and drops when a listed package leaves the image. The scanner already stops applying a row once Trivy reports a fixed version. This does not change the worker advisory window in `scripts/trivy-image-scan.mjs`.

If this summary and the source ever differ, the source wins.

On 5 December 2026 the OpenSSL `3.5.10-1~deb13u1` security update was pinned in the app and worker images, and the CVE-2026-107494 and CVE-2026-124709 suppression rows were removed. The accepted unfixed set in the source table dropped accordingly.
