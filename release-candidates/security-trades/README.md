# Trades: remove the unused direct-update permission (candidate, not applied)

Evidence read from the live database on 2026-12-05 (read-only):
- `trades` has RLS on; owner `postgres` bypasses RLS; FORCE RLS is off.
- Restrictive policies `Workflow writes only INSERT/UPDATE/DELETE` are `false`, so no member can write a trade row directly today.
- Every function that updates `trades` is SECURITY DEFINER and owned by `postgres`.
- App code writes `trades` directly only with the service client (shipping label fields).
- The table held 0 rows.

Effect of `apply.sql`: no behaviour change; it removes the leftover permissive policy the scanner reports.
Undo with `rollback.sql`.
