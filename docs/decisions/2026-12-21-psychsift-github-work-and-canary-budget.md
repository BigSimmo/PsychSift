# Decision: Normal GitHub work needs no confirmation; RAG notice only when results change; eval-canary budget

- **Status:** decided 2026-12-21
- **Source:** the owner, in chat
- **Retires:** `github-work-confirmation-required`, `rag-notify-before-every-edit`

The owner ruled, as part of the 21 December 2026 friction cuts:

- Normal GitHub work on this repository (reads, branches, PRs, CI runs, review threads) no longer needs confirmation.
- For RAG ranking surfaces, agents notify the owner only when a change would alter retrieval/search results, not before every edit.
- A standing eval-canary budget of about A$10 a week covers live canary dispatches; agents report what was spent. Other runs that call OpenAI or the live Supabase database still need the owner's yes.
- Unchanged: Supabase migration merges stay the owner's click, clinical sign-off is owner-only, and no auto-merge is armed by agents.

If this summary and the source ever differ, the source wins.
