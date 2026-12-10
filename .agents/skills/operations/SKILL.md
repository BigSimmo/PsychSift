---
name: operations
description: Batch pending PsychSift operator and provider work in dependency order with approvals. Use for operator runbooks.
---

# Operations

1. Run `npm run workflow:operator-closeout -- --write-evidence`.
2. Inventory pending actions from docs, evidence, logs, and current change without executing them.
3. Deduplicate by outcome and order prerequisites, local proof, approval, execution, verification, and rollback.
4. Separate local/offline actions from GitHub, Supabase, OpenAI, hosting, credentials, and production work.
5. Ask for approval only when the batch is precise enough to execute safely.
6. Record owner, command, expected result, evidence, rollback, and unresolved dependency for each item.
