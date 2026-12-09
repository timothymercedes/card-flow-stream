# Group chat photos, videos, documents and voice messages — NOT applied

Prepared Dec 9 2026 for P2-08. Nothing here has been applied to the shared database.

- `schema.sql`: one new column (`chat_group_messages.attachment`), two more message kinds, one file per message, and one
  new step `send_chat_group_media`. No existing step, rule, permission or message is replaced or changed.
- The step accepts only a file the sender already uploaded into their own private folder for that group, of an approved
  type and size (photos 10 MB, videos 50 MB, PDF 10 MB, voice up to 2 minutes), from a current member of an open group.
- Files are opened only through the per-request check (`/api/message-media/<id>?scope=group`): current members of an open
  group, never after leaving or removal, never after the message was unsent or removed.
- `recovery.sql` switches sending off and keeps every message and file; `recovery-undo.sql` switches it back on.
  `rollback.sql` is rehearsal-only and refuses to run once a file message exists.
- `run.sh`: throwaway local database built from the structure snapshot plus the live Group Messaging and Message rules
  steps (compared with hashes read from the live database). `rehearsal-output.txt` holds the last run: 41 checks.

Until approval the app reads group messages without the file column and shows no file controls.
