# Live chat photo approval — approval candidate

APPLIED LIVE Dec 21 2026 as migration 0276 with Owner approval, body identical to schema.sql. Pre-checks held (no browser UPDATE policy, one insert trigger, is_stream_staff hash unchanged, 0 photos in chat); afterwards both triggers enabled, guests cannot review, 985 messages kept. Not yet checked with two real accounts on a show. No publication or paid services.

`bash run.sh` builds a throwaway local PostgreSQL database with no network listener. Rehearsal Dec 21 2026: 31 checks, 0 failed (isolated evidence, not live or device verification).

## What changes
- `chat_messages` gains `image_status`, `image_reviewed_by`, `image_reviewed_at`. Photos already in chat are marked approved (they were visible under the earlier rule); nothing else in existing messages changes.
- A new insert trigger (`trg_chat_messages_zz_photo_review`, after the existing validation trigger) sets the status itself: the show's host and active moderators post approved photos, every other photo waits. A sender can never choose the status.
- `review_live_chat_photo(message, approve)`: only the show's host or an active moderator; the first decision stands; who decided and when is recorded. Guests have no entry point. Browsers still have no UPDATE rule on chat messages.
- The app already reads the status: a waiting photo's bytes are served only to its sender and the show's team, a declined photo to nobody (src/lib/commNotify.server.ts), and the chat shows Approve / Decline to the team.
- No existing live function is replaced. No orders, bids, payments or fees are touched.

## Before applying, after explicit Owner approval
Confirm on the live database: `chat_messages` still has no browser UPDATE policy, `trg_chat_messages_validate` is still the only insert trigger, and `is_stream_staff(uuid,uuid)` is unchanged (body md5 94d48bd4317af6bbc1caedbfc188f51f on Dec 21 2026). Apply `schema.sql` byte for byte with the migration tool.

## Switching off
`recovery.sql` closes the review entry point and stops holding new photos; every message and decision is kept. `recovery-undo.sql` turns it back on. There is no destructive rollback.
