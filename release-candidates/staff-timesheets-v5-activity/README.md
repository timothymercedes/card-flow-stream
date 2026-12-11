# Staff timesheets, step 5: activity status and inactivity records (APPLIED live Dec 11 2026 as migrations 0196 + 0197)

Applied to the live database on Dec 11 2026 with the Owner's approval, after step 4 (`../staff-timesheets-v4-idle/schema.sql`), in that order. To switch off, use `recovery.sql` (keeps every record); never the destructive rollback once real records exist.

What it adds (Owner's document of Dec 11 2026):
- Six statuses: Active, Idle (default 5 minutes without interaction), Away (15 minutes), On Break, Offline, Clocked Out. Idle that becomes away is one stretch, counted once.
- Disconnection as its own kind of record, worked out by the server from when it last heard from the person (never reported by the browser), so a lost connection is not read as inactivity.
- One presence row per person, so several tabs or devices are never counted twice; interaction anywhere means active.
- A single reminder notice after 30 minutes without interaction (once per stretch). It changes nothing.
- Owner-only settings for the three times (history kept), Owner-only team status, and staff explanations of their own records that the Owner accepts or declines. A record is never changed or removed.
- The monitoring notice becomes version 3, so every staff member acknowledges it again before their next clock-in.

Files: `schema.sql` (3 tables, 12 new functions, 5 replaced, 2 widened value lists), `rollback.sql` (rehearsal and pre-use only; keeps everything once records exist), `recovery.sql` / `recovery-undo.sql` (production switch-off: closes the entry points, keeps every record), `scenarios.sql`, `scenarios-recovery.sql`, `run.sh`.

`bash run.sh` builds a throwaway local Postgres from the structure-only snapshot, replays steps 1-4 with their scenarios, checks the functions against the live hashes, applies step 5, proves nothing else changed and that rollback returns exactly to step 4, then runs every scenario. Last run: ALL 445 CHECKS PASSED (about 135 of them are step 5's own). The shared database is never contacted.

It never clocks anyone out, never deducts inactivity from recorded hours, and creates no record for time before it is applied.
