# PB Arena retirement — database write-lock (applied Dec 9 2026 as migration 0154 after owner approval)

What it does: removes browsers' permission to add, change or delete Arena records (11 tables). Reading is unchanged, so each member still sees their own history on the retirement page. No record, table, rule or function is removed.

- `schema.sql` — the change. `recovery.sql` — the undo (restores exactly the permissions read from the live database on Dec 9 2026; deletes nothing).
- `run.sh` — private rehearsal on the structure-only copy with invented members; `rehearsal-output.txt` — 38 of 38 checks.
- Limits of the rehearsal: the structure copy carries no Arena triggers and no column-level read permission for battles; neither is touched by the change.
