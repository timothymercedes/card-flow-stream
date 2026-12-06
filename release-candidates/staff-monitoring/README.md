# Owner staff monitoring — isolated approval candidate (v2, Dec 6 2026)

Nothing here is imported by the app, placed in a migration folder or applied to the shared database. No staff
heartbeat or telemetry is collected anywhere. Read-only check on Dec 6: none of these tables/functions exist live.

`bash release-candidates/staff-monitoring/run.sh` builds a throwaway, socket-only local PostgreSQL from the
structure-only snapshot of the live database (real `has_role`, `is_user_suspended`, `protect_owner_role` code and the
live role-table rules; no live rows), applies `schema.sql`, runs the checks, rolls back and destroys the database.
Last run: **ALL 89 CHECKS PASSED**.

## Files
- `schema.sql` — the complete proposed tables, row rules, grants, append-only and server-clock triggers, indexes,
  Eastern Time boundary function and owner-only time summary.
- `rollback.sql` — removes only what `schema.sql` adds (destroys history; export first).
- `setup.sql`, `seed.sql` — rehearsal-only stand-ins and invented staff signals.
- `scenarios.sql`, `scenarios-owner.sql` — the 89 checks.

## What the rehearsal proves
- Read: owner sees all three tables; administrator, moderator, support, ordinary member and a suspended
  administrator see zero rows; signed-out visitors are refused outright. A suspended owner account loses access
  immediately and regains it when the suspension is lifted.
- Self-promotion: an administrator cannot insert, change or delete owner roles; only one owner can exist.
- Write: no browser role (owner included) can add, edit or delete. The trusted server can only append; it cannot
  edit, delete or truncate. The table owner hits the append-only trigger for update, delete and truncate.
- Integrity: record times are always the database clock; duplicate heartbeats, heartbeats filed under another
  person's session, unknown event types and oversized audit details are refused.
- Time: sign-in alone = 0; background tab, >5 min without interaction, >45 s silence and offline are never
  active; overlapping tabs merge instead of adding; non-owners are refused the summary.
- Eastern Time: winter/summer midnight, 23-hour and 25-hour daylight-saving days, Monday–Sunday week, month, year.

## Limits (not proven here)
- A database superuser can disable triggers or drop tables; real permanence needs verified backups and
  separation of duties. Backup coverage and an actual restore have not been tested.
- The rehearsal uses broad table grants on pre-existing tables and local role stand-ins; hosted default
  privileges may differ, which is why `schema.sql` revokes everything before granting.
- No ingestion endpoint exists. Before any collection: a server handler that derives staff identity/role from the
  verified session, rate-limits, validates payloads and re-checks active status; staff notice/consent and lawful
  retention decided with counsel. Proposed default retention: keep indefinitely, no automatic purge.
- Heartbeats are browser signals and can be falsified; results are estimates, not payroll evidence.
- Heartbeat volume: about 2,880 rows per staff member per 24 h of open tab; yearly partitioning/roll-ups should be
  designed before multi-year use.
- The existing `admin_action_log` stays administrator-readable; this candidate does not change it.

## Approval needed to go further
1. Apply `schema.sql` to the shared database (new objects only).
2. Build and review the ingestion handler and switch collection on.
3. Retention/backup decision.
