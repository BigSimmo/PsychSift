# Decision: PsychSift PR #4071 safety, PHI, governance, and UI fixes and hazard reseal approved

- **Status:** decided 2026-12-28
- **Source:** `docs/clinical-hazard-controls.json`, find "SAFETY-CHIP-VOCABULARY"

On 28 December 2026 at 20:46 AWST (`2026-12-28T12:46:24Z`), the owner (`BigSimmo`) approved pull
request #4071 (`3fd088aa`) in formal GitHub review `REV 6530528310`:

> I have reviewed PsychSift PR #4071 (3fd088aa) and approve it. I have re-reviewed hazards H2, H3,
> H5, and assurance decision SAFETY-CHIP-VOCABULARY (plus H4 digest); update their review dates to
> 2026-12-28 (expires 2027-03-23), run governance:seal-hazard-controls and snapshot:hazards, record
> the decision in docs/decisions/ with docs:update, and merge once checks pass.

This records the owner's clinical sign-off for PR #4071's PHI, crisis/overdose, route declaration,
source-expiry governance, and clinical UI warning changes, renews review dates (`2026-12-28` to
`2027-03-23`) in `docs/clinical-hazard-controls.json` for hazards `H2`, `H3`, and `H5` and
assurance decision `SAFETY-CHIP-VOCABULARY`, and reseals the four changed reviewed paths
(`src/lib/answer-render-policy.ts`, `src/lib/clinical-safety.ts`, `src/lib/source-governance.ts`,
and `tests/clinical-safety.test.ts`, including `H4`'s shared digest). Hazards `H1`, `H4` (dates),
`H6`, and `H8`, the top-level register dates, and the other four assurance decisions were not
re-reviewed here.

If this summary and the source ever differ, the source wins.
