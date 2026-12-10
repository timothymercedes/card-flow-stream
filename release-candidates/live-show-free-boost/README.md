# Weekly free live-show boost — review candidate

One free 60-minute boost per approved seller each week, separate from Marketplace listing boosts. The database
computes Monday midnight in America/New_York (DST-aware), locks the seller/week during a claim, and records every
claim. The same show cannot claim twice in one week. Unused allowance is never stored as a balance or carried
forward, and no scheduled renewal exists.

The Owner alone can change future allowance (1–10) and duration (5–240 minutes). Existing claims keep their
recorded end. Expiry needs no job: ranking and countdown compare the stored end with the current time, so the
show returns to organic rank without changing its live status or interrupting video.

`run.sh` rehearses permissions, seller approval, public/live eligibility, duplicate and concurrent claims,
weekly reset, Owner controls, paid-field isolation, browser-tamper refusal, no renewal and record-preserving
switch-off on throwaway PostgreSQL.
