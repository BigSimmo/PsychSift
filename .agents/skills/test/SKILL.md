---
name: test
description: Run the smallest relevant local PsychSift test and widen only when needed. Use for test or regression proofs.
---

# Test

1. Inspect the touched behavior and existing nearby tests before selecting a command.
2. Prefer a single Vitest or Playwright target; use `npm run test:focused -- --files <paths>` only for safe source-only changes.
3. Add the smallest deterministic regression proof when behavior is unprotected.
4. Let the repository coordinator admit up to two focused Vitest/read-only typecheck leases from different worktrees. Run full Vitest, coverage, lint, build, Playwright, and live-provider checks exclusively, and rerun the smallest failing check after each fix.
5. Keep live/provider-backed tests approval-gated.
6. Report exact commands, exit codes, coverage limits, and tests not run.
