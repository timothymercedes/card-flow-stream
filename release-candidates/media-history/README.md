# Member media history (APPLIED Dec 19 2026 as migration 0264, Owner-approved)

Owner directive Dec 19 2026. Approved by the Owner Dec 19 2026 02:54 UTC and applied with apply.sql (schema.sql plus one recovery run).

What it adds: one table, `member_media_history`, that records pictures members have already uploaded (profile
pictures, cover photos, store logos and banners) with their original upload time, and two steps:
`recover_member_media()` (service only, repeatable, records each file once) and `set_member_media_visibility()`
(the owner chooses whether one of their pictures is shown).

What it never does: copy, move or delete a file; record a deleted post kept for staff (`retained/`); record a file
of an account that no longer exists; invent a date; make anything public. Every recovered record starts private.

Found on the shared database on Dec 19 2026 (read only):
- 23 profile-picture files, 31 store/listing files and 18 personal-profile files; no current picture points at a
  missing file.
- Earlier pictures still stored and recoverable: 6 profile pictures (5 @timothymercedes, 1 @TheOnePieceShop) and
  7 store files (6 @timmy013120, 1 @MeekM).
- Not recoverable to a member: 5 files of accounts that no longer exist, and 6 deleted posts kept for staff.

Rehearsal: `run.sh` on a private copy, 27 checks, Dec 19 2026 (`rehearsal-output.txt`).

Apply order when approved: `schema.sql`, then run `recover_member_media()` once. Switch off with `recovery.sql`
(keeps every record; `recovery-undo.sql` reverses it). `rollback.sql` is rehearsal-only and refuses while records
exist. The Photos section and the "publish this update" choice read this table only after it is applied; until
then they show current pictures only.
