# Decision: No standing auto-merge on PsychSift pull requests

- **Status:** decided 2026-12-12
- **Source:** `docs/agents/pull-request-workflow.md`, find "No standing auto-merge (owner ruling 2026-12-12"

The owner ruled that there is no standing auto-merge. Agents do not arm, disarm or change auto-merge on any pull request, ordinary or migration, and do not change repository auto-merge or branch-protection settings. The owner merges, and may arm auto-merge himself only on an eligible non-migration pull request; a `supabase/migrations/**` pull request is merged by hand. This replaces the 2026-09-16 permission to arm auto-merge when opening an ordinary pull request.

- **Retires:** `agent-arms-auto-merge-at-open`

If this summary and the source ever differ, the source wins.
