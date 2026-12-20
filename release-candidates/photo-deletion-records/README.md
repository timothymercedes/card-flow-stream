# Permanent picture deletion records (APPLIED LIVE Dec 20 2026, migration 0273, owner-approved, body identical to schema.sql)

Owner directive Dec 20 2026 22:09 UTC: a picture a member deleted on purpose must never come back through
historical recovery, synchronization or caching.

What it adds: one table, `member_media_deletions` (who, which kind, where the file was stored, when), a guard on
`member_media_history` that quietly skips any attempt to record a deleted place again, and one server-only step,
`delete_member_media`, that writes the deletion record and removes the history record together.

What it never does: change or remove an existing record, move or delete a file, touch Vault cards, Community
posts, reactions, comments or branding in use. Browsers get no access to the new table at all; the server may
read and add records, never change or remove them.

Rehearsal: `run.sh` on a private copy of the live structure, 36 checks, Dec 20 2026 (`rehearsal-output.txt`).

App behaviour: `removeAlbumPicture` already calls the new step and falls back to the earlier plain removal while
the step does not exist, so the app works the same before and after the change is applied.

Applied from `schema.sql`; checked afterwards on the live database: 21 picture records unchanged (same fingerprint
before and after), no deletion record yet, browsers have no access, the server can add and read only. Switch off with `recovery.sql` (keeps every deletion
record; `recovery-undo.sql` reverses it). `rollback.sql` is rehearsal-only and refuses while records exist.

Hidden pictures (same directive) need no database change: the server moves a hidden picture's file from public
storage into the member's private storage and back when it is shown again.
