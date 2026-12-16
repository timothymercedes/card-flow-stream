# Founder Program isolated rehearsal

Run `bash release-candidates/founder-program/run.sh`. It creates a throwaway local Postgres, switches away from root when necessary, strips inherited connection variables, loads the structure-only snapshot, applies schema.sql and fix-01.sql (identical to recorded 0204/0205), then scenarios and concurrent races. It never contacts the app's data or a payment provider. Last run: **256 checks passed**.

Covers concurrent rank allocation (1,100 attempts), duplicates/immutability, single/dual/same founder shares, rounding, monthly limits, refunds/retries/races, company source accounting, simulated transfers/deficits, withdrawal recovery, ET states/agreements/expiry and non-destructive recovery. See docs/development/founding-member-plan.md for coverage limitations and unresolved policy/provider blockers.

All settings default off. Recovery disables settings and hooks but keeps records. Undo re-enables hooks, not program settings. No destructive rollback once records exist. Example draft rows belong in db/seed.sql, not migration files or ad-hoc API setup scripts.
