# Decision: Retire the former hosted PsychSift staging environment

- **Status:** decided 2026-12-22
- **Source:** the owner, in chat
- **Task:** JOSA-1732
- **Retires:** `former-hosted-staging-gate`

The owner reported deleting the dedicated Supabase staging project and asked to complete the retirement.
The former GitHub Actions workflow and its daily monitor entry are retired.

The [two-doctor separation objective](2026-10-21-staging-gate-before-live.md) still applies.
The standalone harness and its offline tests remain available. Current hosted release evidence is unavailable.
A future hosted proof requires a separately approved, isolated synthetic environment.

If this summary and the source ever differ, the source wins.
