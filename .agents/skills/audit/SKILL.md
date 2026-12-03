---
name: audit
description: Run a read-only PsychSift repo audit with severity-ranked findings. Use for repo audits or risk assessments.
---

# Audit

1. Define scope, read `docs/codex-review-protocol.md`, and for a PR check its comments for a `Review record` at the current head and same scope (see [Records](../../../docs/agents/pull-request-workflow.md#records)).
2. Inventory architecture, trust boundaries, changed areas, tests, and documented controls.
3. Trace realistic correctness, security, privacy, clinical, data-loss, and reliability failures.
4. Prove findings with exact files, lines, triggers, impact, and focused checks.
5. Rank findings by severity and distinguish confirmed defects from residual risk.
6. Remain read-only unless the user explicitly asks for fixes; keep provider checks approval-gated.
