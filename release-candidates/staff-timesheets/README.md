# Staff timesheets and activity — applied to the live database Dec 7 2026 03:34 UTC (migration 0137), Owner review pending

`schema.sql` adds five tables with explicit service-role grants, RLS and FORCE RLS. Staff call owner-scoped database functions for their shifts, breaks and correction requests. Only the Owner can review all staff records and decide corrections. Existing application tables, policies and functions are unchanged.

`bash run.sh` builds a throwaway PostgreSQL database from a structure-only snapshot, tests the candidate, verifies unchanged existing schema fingerprints, rehearses rollback, then reapplies. Latest result: **96/96 checks passed**. No shared database was contacted or modified.

## Covered
Clock-in/out, duplicate clock-in refusal, breaks, monitoring acknowledgment, owner-scoped reads, separate clocked/break/interaction figures, correction requests, owner decisions, preservation of recorded times, same-shift pending deduplication, overlap refusal against existing shifts, historical retention after role removal, audit action projection without contents, rollback.

## Not release-ready
- The browser screens were exercised with simulated server answers, not against a hosted isolated application/database.
- The candidate needs concurrency tests for correction approval and clock-in. Checking overlap without a per-staff transaction lock is not sufficient evidence against simultaneous approvals.
- Activity ingestion requires further review: explicit acknowledgment rechecks, bounded reporting, browser background/resume classification and abuse controls. A browser yes/no signal is not proof of work.
- Role checks need suspension/account-status review and integration with the approved personal-code boundary before activation.
- Owner self-correction decisions are refused; a separate approved recovery/review process would be needed.
- Retention/backups/export procedures require approval. No deletion schedule exists.
- The older `staff-monitoring` candidate remains separately ON HOLD; this candidate does not activate it.

Do not apply this candidate or enable tracking until those gaps have been reviewed and tested. Rollback deletes the new tables, so any genuine records would first need protected export and retention approval.


Update: `schema.sql` now takes a per-staff lock in clock-in and correction decisions; 96/96 checks re-run before applying. Live permission checks: `.lovable/reviews/staff-time-tracking-review.md`.
