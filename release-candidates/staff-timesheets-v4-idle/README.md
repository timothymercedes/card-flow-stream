# Staff timesheets, step 4: idle time (candidate, NOT applied)

Waits for the Owner's separate approval. Nothing in this folder is imported by the app or sits in a migration directory.

- `schema.sql` — the complete migration: two new tables (`staff_shift_idle_periods`, `staff_time_idle_settings`), seven new functions, five replaced functions (`staff_time_policy_version`, `staff_time_status`, `staff_time_shift_json`, `staff_clock_out`, `staff_break_start`). No existing table, row, policy or grant changes.
- `rollback.sql` — restores the five functions exactly and removes the additions. Once real idle periods exist it keeps the two tables (locked), so a rollback never destroys a record.
- `scenarios.sql`, `run.sh` — the rehearsal. `bash run.sh` builds a throwaway local Postgres from the structure-only snapshot, replays steps 1-3 and their scenarios, checks the five functions are byte-identical to the live ones, applies step 4 and runs every scenario. `SHOW_ALL=1 bash run.sh` lists each check. The shared database is never contacted.

Applying it raises the monitoring-notice version to 2, so every staff member (Owner included) must acknowledge the updated notice before their next clock-in. Anyone clocked in at that moment stays clocked in; their idle time is not collected until they acknowledge.
