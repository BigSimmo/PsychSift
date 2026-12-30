# Decision: PsychSift PR #4068 verification, synthesis, Option A synopsis, and hazard reseal approved

- **Status:** decided 2026-12-28
- **Source:** `docs/clinical-hazard-controls.json`, find "H6"

On 28 December 2026 at 20:46 AWST (`2026-12-28T12:46:51Z`), the owner (`BigSimmo`) approved pull
request #4068 (`00f3610e`) in formal GitHub review `REV 6530532696`
(https://github.com/BigSimmo/PsychSift/pull/4068#pullrequestreview-6530532696):

> I have reviewed PsychSift PR #4068 (00f3610e) and approve it. Keep retrieval_synopsis in
> sourceTextForResult for now (Option A). I have re-reviewed hazards H1, H4, and H6; update H6
> review dates to 2026-12-28 (expires 2027-03-23), run governance:seal-hazard-controls and
> snapshot:hazards, record the decision in docs/decisions/ with docs:update, run the live eval-canary
> pair within the weekly budget, and merge once checks pass.

This records Option A (keeping withdrawal-filtered `retrieval_synopsis` in `sourceTextForResult`
in `src/lib/answer-verification.ts` while excluding `memory_cards` and `index_unit`), renews review
dates (`2026-12-28` to `2027-03-23`) in `docs/clinical-hazard-controls.json` for hazard `H6`
(`H1` and `H4` remain `2026-12-24` to `2027-03-23`), and reseals the three changed reviewed paths
(`src/lib/answer-verification.ts`, `src/lib/rag/rag-claim-support.ts`, and
`src/lib/source-text-sanitizer.ts`) via `governance:seal-hazard-controls`, with
`snapshot:hazards` and `docs:update` run to refresh derived indexes. Hazards `H2`, `H3`, `H5`, and
`H8`, the top-level register dates, and all five assurance decisions were not re-reviewed here. The
live `eval-canary` pair was not executed as part of this commit because the required live
`OPENAI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` credentials are unavailable in this environment and
`.github/workflows/eval-canary.yml` runs on `repository_dispatch` from `main` rather than a pull
request branch; the latest scheduled run (`52149809590`, `2026-12-27`) failed golden retrieval.

If this summary and the source ever differ, the source wins.
