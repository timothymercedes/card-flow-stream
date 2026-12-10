# Private calling in Chat (APPLIED LIVE Dec 10 2026, migration 0188, body identical to schema.sql)
Voice, video and group calls between verified members, independent from live shows. `bash run.sh` rehearses on a throwaway
local Postgres (never contacts the shared database): 136 checks in rehearsal-output.txt.
Switch off in production only with `recovery.sql` (stops new calls, keeps every record). `rollback.sql` is rehearsal-only.
