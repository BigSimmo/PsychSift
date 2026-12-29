# Decision: RAG evals, PR policy, CI scope, and workflow hardening approved

- **Status:** decided 2026-12-28
- **Source:** `scripts/pr-policy.mjs`, find "Audit PS-EVL-05: scope, privacy, gating, embedding inputs, worker ingestion/OCR/assertion"

On 28 December 2026 at 20:47 AWST (`2026-12-28T12:47:16Z`), the owner (`BigSimmo`) approved pull
request #4069 in formal GitHub review `REV 6530537252`:

> I approve PsychSift PR #4069 changes to scripts/ci-change-scope.mjs, scripts/pr-policy.mjs,
> eval-canary.yml, and sast.yml. Record the decision in docs/decisions/ and add the Required check
> change approved line to the PR body.

This approves the required-check producer updates in `scripts/ci-change-scope.mjs` (routing 43
ranking, verification, worker, alias, retry, and migration SQL paths to `rag_eval_changed=true`)
and `scripts/pr-policy.mjs` (expanding `clinicalRiskPatterns` and `ragRankingPatterns` for audit
`PS-EVL-05` and adding `scripts/pr-policy.mjs` to `requiredCheckProducerPatterns`), together with
`.github/workflows/eval-canary.yml` (raising default `ANSWER_CASE_LIMIT` from 44 to 49 so legacy
cases #45–#49 run without eviction) and `.github/workflows/sast.yml` (adding `--config p/python`
and documenting `src` coverage). This record is the owner's approval behind pull request #4069's
`Required check change approved:` line.

If this summary and the source ever differ, the source wins.
