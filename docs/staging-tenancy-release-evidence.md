# Staging tenancy release evidence

> The former hosted PsychSift staging environment and its GitHub Actions workflow were retired.
> This document preserves the evidence contract and the safeguards of the standalone harness.
> The [retirement decision](decisions/2026-12-22-retire-hosted-staging.md) records the open evidence gap.

The cross-tenant staging harness is the executable proof that the service-role API
layer preserves private owner boundaries. It is intentionally separate from PR and
local verification because it signs in to a hosted staging app, writes synthetic
fixtures to a dedicated staging Supabase project, and then removes them.

## Safety contract

Run `npm run test:cross-tenant:staging` only against a dedicated staging deployment.
The harness exits before creating clients or writing data when any required value is
missing or placeholder-like, the project ref is the production ref
`sjrfecxgysukkwxsowpy`, or the Supabase URL does not match the declared project ref.
It also refuses the production app host and subdomains, refuses HTTP redirects,
requires a full checkout SHA, and requires `GET /api/health` to report the expected
deployed SHA before it creates a Supabase client or writes a fixture.

`scripts/resolve-staging-deployment.mjs` chooses that expected SHA first (read-only). A dispatched
release proof stays **exact**: staging must run the checkout commit. The nightly run and the main-push
staging gate may also accept an **equivalent** commit: an ancestor of the checkout where nothing in
between changes a file `railway.app.json` watches, because Railway does not redeploy for those files.
The evidence file (schema version 3) records `deploymentRelation` as `exact` or `equivalent`; only an
`exact` record is release evidence. If an app file is waiting and staging has not deployed it, the
run reports `STAGING_STALE` and says plainly that separation was not tested. This only stays rare if the
staging app service deploys each `main` push by itself; without that, every app change leaves staging stale.
When staging has already moved on to a newer commit with different app files, the run reports `superseded`,
skips the harness and leaves the alert issue alone, because the newer commit's own run proves it. The
nightly passes such a run; the main-push gate fails it, which holds that commit's live deploy until the newer
commit's own gate run passes, so nothing goes live untested.
It signs both test accounts in before creating the service-role client and refuses to
write fixtures if both credentials resolve to the same user.

The staging app used by this check must:

- target the same dedicated staging Supabase project;
- set `RAG_PROVIDER_MODE=offline` with no OpenAI key, which the harness proves by
  requiring `GET /api/health` to report `checks.openaiConfig: "skipped"` alongside the
  deployed SHA. The source-only answer step then accepts only provider-free fallback codes
  (`provider_offline`, `low_signal`, `coverage_gap`, `no_candidates`, `unsupported`).
  The synthetic fixture cannot support a clinical answer, so an offline app answers it
  through an evidence gate rather than with `provider_offline`;
- use two distinct, non-human test accounts that are not used interactively; and
- avoid running an ingestion worker during the short check, because full reindex is
  exercised last and the harness owns cleanup.

The former GitHub Actions workflow received these repository secrets. A local operator invocation
still uses the same environment variable names for a separately approved staging target.

| Secret                                                       | Purpose                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| `CROSS_TENANT_STAGING_APP_URL`                               | HTTPS origin of the offline staging app                     |
| `CROSS_TENANT_SUPABASE_URL`                                  | Dedicated staging Supabase HTTPS origin                     |
| `CROSS_TENANT_PROJECT_REF`                                   | Dedicated staging project ref                               |
| `CROSS_TENANT_PUBLISHABLE_KEY`                               | Staging publishable/anon key                                |
| `CROSS_TENANT_SERVICE_ROLE_KEY`                              | Staging service-role key used only for fixtures and cleanup |
| `CROSS_TENANT_USER_A_EMAIL` / `CROSS_TENANT_USER_A_PASSWORD` | First staging test user                                     |
| `CROSS_TENANT_USER_B_EMAIL` / `CROSS_TENANT_USER_B_PASSWORD` | Second staging test user                                    |

`CROSS_TENANT_DOCUMENT_BUCKET` is an optional repository variable and defaults to
`clinical-documents`. The harness reads only the `CROSS_TENANT_*` namespace; it does
not fall back to production application credentials.
The workflow injected `CROSS_TENANT_CHECKOUT_COMMIT_SHA` from the GitHub run.
A local operator invocation must supply the full 40-character SHA explicitly.

## Proof matrix

Each run creates one private document, page, lexical chunk, and storage object for
each user under a unique run ID. It then proves:

| Surface            | Owner proof                          | Cross-tenant proof                           |
| ------------------ | ------------------------------------ | -------------------------------------------- |
| Document list      | A and B each find their own fixture  | B cannot list A's fixture                    |
| Document detail    | A receives A's document              | B receives 404 for A's document              |
| Signed URL         | A receives a signed URL              | B receives 404                               |
| Labels             | A creates a manual label             | B receives 404                               |
| Mutation           | A renames A's document               | B receives 404                               |
| Universal search   | A finds A's document                 | B gets no A result                           |
| Offline retrieval  | A retrieves A's chunk                | B gets an empty scope and result set         |
| Source-only answer | A gets cited source-only evidence    | B gets unsupported with no sources/citations |
| Reindex            | Not queued in the workerless profile | B receives 404                               |

The same run then proves On Call and Roster separation on a disposable demo team that A manages
(`scripts/lib/cross-tenant-roster-probe.ts`). It seeds a publication, two of A's shifts, a requested and an
accepted swap from A to B, and an open shift A posted, all inside that team, and checks that: an outsider is
refused every read and write, including publishing; a member who is not the manager cannot publish, cancel
A's swap, approve a swap, or cancel A's open shift; a manager cannot approve a swap they are part of; and a
removed member loses access at once. Deleting the disposable service removes every seeded row.

Cleanup runs in `finally` semantics in reverse dependency order, including run-time
query telemetry for the two dedicated test users, reindex jobs/stages, labels,
chunks, pages, documents, and storage objects. Cleanup failure makes the run fail.
The test never skips a scenario when explicitly invoked.

## Release evidence

Historically the workflow ran nightly, on manual dispatch, and on app-changing pushes to `main`
when `STAGING_GATE_ENFORCE` was enabled. Hosted evidence is currently unavailable.
A successful hosted release record must meet all three requirements.

1. completed within the previous seven days;
2. checked out the exact candidate SHA and observed the same full SHA in the
   staging app's `/api/health` response; and
3. retained the `staging-tenancy-evidence-<run-id>` artifact.

The JSON artifact records both checkout and deployed SHAs, workflow URL, staging project identity,
completed scenario checkpoints, final status, and cleanup status without including
credentials. A missing artifact, failed cleanup, stale run, different project, or
non-offline answer is not acceptable release evidence.

The deployment SHA is self-reported release metadata, not cryptographic environment
attestation. Exact equality still prevents a release record from silently combining
one checkout with another deployed candidate.
