---
name: migrate
description: Review PsychSift migrations for safety, reversibility, RLS, grants, and locking. Use for Supabase schema changes.
---

# Migrate

1. **Database changes:** first read and follow `AGENTS.md` "Supabase project safety". Merging a migration changes the live clinical database within seconds, and only Josh clicks Merge.
2. Inspect migration order, current schema snapshots, generated types, dependent queries, and rollback expectations.
3. Review destructive operations, locks, defaults, nullability, backfills, function security, grants, and RLS.
4. Prefer additive, idempotent, staged changes with explicit validation and rollback.
5. Run static migration, grant, owner-scope, type, and focused unit checks offline.
6. Do not apply, reset, repair, link, or compare against live Supabase without explicit approval.
7. Report forward plan, rollback, data risk, compatibility window, and gated live proof.
