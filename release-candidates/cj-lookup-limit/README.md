# CJ lookup limit — APPLIED LIVE (Dec 16 2026, migration 0244, Owner decision: 120 per staff member per hour)

`schema.sql` adds the cj_lookup_usage counters (no browser access) and cj_lookup_take(), which counts one lookup for the
signed-in Owner or Admin and answers allowed / remaining / resets_at. The limit is fixed inside the step.
`run.sh` rehearses it on the structure-only copy (17 checks, including 240 simultaneous lookups stopping at 120).
Switch off with `recovery.sql` (keeps the counters; the app treats a missing step as no limit). The hosted catalog scan is not counted.
