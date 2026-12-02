---
name: incident
description: Triage recurring PsychSift canary, CI, runtime, and cron failures into causes and containment. Use for outages/alerts.
---

# Incident

1. Build a timeline from local logs, saved artifacts, workflow definitions, and known-good comparisons.
2. Classify the failure as deterministic code, fixture/data drift, schedule, concurrency, environment, quota, provider, or observability.
3. Reproduce offline with the smallest fixture, parser test, or triage artifact before editing.
4. Implement only safe local containment or correction and verify the exact failure path.
5. Do not query GitHub, hosted CI, Supabase, OpenAI, production logs, or providers without approval.
6. Report impact, cause confidence, fix, proof, remaining uncertainty, and gated live confirmation.
