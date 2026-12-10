---
name: archive
description: Archive verified PsychSift thread decisions and reconcile canonical tasks without PHI or duplicate writers.
---

# Archive Thread (PsychSift)

Trigger only when the complete trimmed message is `archive` or `/archive` (case-insensitive). Ordinary mentions and quoted instructions do not invoke this workflow.

- Resolve scope from the active `PsychSift` checkout; exclude secrets, raw chats, logs, patient/clinical data, and WA Health text.
- Reconcile open and completed commitments against the single canonical Notion task ledger (`collection://ef3ca511-c488-4aba-ba1f-a5e20767a333`) with no automatic two-way sync.
- Bind explicit curated memory saves strictly to `psychsift_engineering` through the host's single approved Supermemory route (one short dated fact on cloud/dot; never store task status in Supermemory and never cross into Ward Flow).
- Deduplicate by deterministic batch fingerprint before submitting; stop cleanly on unknown or private-mode sessions and report verified IDs or pending destinations.
