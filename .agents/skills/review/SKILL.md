---
name: review
description: Review PsychSift diffs, branches, or approved PRs for high-confidence defects. Use for code/diff review.
---

# Review

1. Read `docs/codex-review-protocol.md`, and for a PR check its comments for a `Review record` at the current head and same scope (see [Records](../../../docs/agents/pull-request-workflow.md#records)).
2. Resolve the local target SHA and check whether the same scope was already reviewed.
3. Inspect changed behavior and realistic failure paths; prioritize reproducible P0-P2 findings.
4. Cite exact files and lines, trigger, impact, and the smallest proof or fix.
5. Normal GitHub work on this repository (reads, PR comments, review threads, CI runs) needs no confirmation (owner ruling 2026-12-21); provider-backed services still need explicit approval.
6. Record a completed PR review as one `Review record` comment on the PR; a branch with no PR gets no record, so report it in the reply.
