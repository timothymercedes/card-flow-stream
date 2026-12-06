# Owner staff monitoring — isolated approval candidate

Nothing in this folder is imported by the app or applied to the shared database.
`bash release-candidates/staff-monitoring/run.sh` creates a socket-only throwaway PostgreSQL database, unsets all managed connection variables, rehearses policies, and destroys that database. It copies no customer records.

## Delivered now
- `/admin/owner/staff-activity`: caller-authenticated, owner-role checked read of the existing owner-only private-access log. No service credential is used. Name, role, Eastern calendar dates, paging, and re-authorized current-page CSV export.
- Conservative pure time-estimate engine: login alone is not active, hidden/disconnected/stale heartbeats never count as active, duplicate sequences deduplicate and overlapping tabs union rather than sum. Unobserved time is distinct from idle time.
- Candidate append-only `staff_monitoring_events`: UUID staff identity and immutable label survive account departure (no cascade FK); server receipt timestamps; unique session/tab/sequence; authenticated SELECT with owner-only policy; no client write or anonymous grants; service SELECT/INSERT only; mutation trigger; historical indexes.

## Must be approved/designed before activation
1. Review the exact candidate SQL and retention policy, then separately approve the shared database migration. This is a prototype schema, not a complete production collection engine.
2. A trusted ingestion handler must derive the staff account/role/session itself, validate bounded payloads, assign server timestamps, enforce sequence/idempotency and rate limits, and recheck active-account status. Browser timestamps must never be authoritative. Do not import or start heartbeats against production before that engine is reviewed.
3. Add app-bound trusted click/scroll/navigation heartbeats, page allowlists, focus/visibility/offline transitions, session expiration and reconnect handling. Do not log keystroke values, screens, messages or personal browsing. Data is estimated activity, not proof of work or unattended payroll evidence; clients can falsify signals.
4. Administrative mutation events must be written by the authoritative server action or same database transaction with redacted safe before/after fields. An activity heartbeat does not prove an action succeeded. Reuse existing audits, but do not copy sensitive arbitrary JSON into the owner endpoint.
5. Decide employment notice/consent and lawful retention with counsel. Proposed default: no automatic deletion or arbitrary weekly/yearly retention limit. Reporting views are not retention policies. Legal erasure/retention exceptions require documented owner-authorized procedures; no purge exists here.
6. Verify backup coverage, encryption/access boundaries, backup retention and an actual isolated restore before claiming durable permanent history. The local rehearsal tests immutability, not provider backups or disaster recovery. Privileged database operators can still alter triggers/schema; backups and separation of duties are necessary.
7. Add multi-year rollup/query performance tests, year/employee/action/resource filters, durable session totals and complete-range export jobs with independent owner checks. Current screen only exports its authorized 25-row page and displays historical private-access events.

## Existing access evidence
Read-only deployed inspection on Dec 6 found exactly one owner role. `has_role` checks active account/suspensions. `admin_assign_role` and `admin_remove_role` reject owner assignment/removal and any modification of the owner account; admins cannot change admin memberships. Existing private-access-log policy is owner-only. The unrelated existing `admin_action_log` remains admin-readable: this candidate does NOT claim it is owner-exclusive or change that policy.

## Rehearsal scope
Owner sees seeded monitoring event; admin and nonowner see zero; client cannot forge/delete events or self-promote; service cannot update/delete; table-owner mutation hits immutable trigger. SQL role-write test uses an isolated minimal role fixture, while deployed protected-role RPCs were reviewed read-only, not invoked on production.
