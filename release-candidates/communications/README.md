# Communications update (private messages, live chat, evidence, alert choices)

Status: APPLIED to the shared database on Dec 5 2026 (owner approved 04:51 UTC) as drizzle migration 0129, identical to apply.sql; the private message-attachments bucket exists. rollback.sql remains the way back.

## What it changes
- `apply.sql`: additive only. New columns on direct_messages, chat_messages and notification_preferences; five new
  tables (user_messaging_prefs, dm_conversation_settings, message_reactions, stream_chat_settings, message_evidence);
  replaces the two existing validation functions with stricter versions; adds edit / unsend / read / presence /
  pin / remove / report functions; one upload rule for the private `message-attachments` storage bucket.
- The bucket itself is created separately (private, 50 MB limit, photo/video/PDF/audio types only).
- `rollback.sql`: restores the two validation functions byte-for-byte as they were and removes the new rules and
  functions. New columns stay (unused). Data-bearing tables are only dropped if the commented lines are run on purpose.
- `run.sh`: harness + apply twice + 105 scenarios + rollback + re-apply on a local throwaway Postgres.

## Rules enforced in the database (not only on screen)
- Blocks stop messages, attachments, reactions, replies and status in both directions.
- Message requests: accepted either way, the sender's own pending request (max 5 messages until accepted), or a shared order.
- A recipient can only flip "read"; text can never be changed except through edit (15 minutes, sender only) or unsend.
- Read status reaches the sender only when both people keep read receipts on.
- Live chat mute, timeout, ban and slow mode refuse the message server-side; replies cannot reach someone who blocked you;
  photos only when the host allows them.
- Every edit, unsend, removal, pin and report writes an append-only evidence row with the previous text/attachment,
  actor and timestamps. Members and staff browsers cannot read it; owner/admin review goes through a server function
  that requires a written reason and logs the access before returning anything.

## Proposed retention schedule (needs owner approval; nothing is purged automatically yet)
| Record | Kept for |
| --- | --- |
| Evidence of edits, unsends, removals, pins | 24 months from the event |
| Evidence attached to a report, dispute or chargeback | set `legal_hold`; kept until 12 months after the case closes |
| Stored attachments of unsent messages | same as their evidence row |
| Staff access log for evidence reviews | 36 months |
| Visible messages and live chat | unchanged by this update |
`purge_expired_message_evidence()` deletes only rows past their date and not on hold. It is not scheduled by this update.

## Not included / external
- Text messages need a Twilio connection plus a `TWILIO_FROM_NUMBER`; until then the app says so and sends nothing.
- No malware scanning service is connected; protection is a strict type allowlist, size limits, random stored names,
  content-signature check on every download and no public links.
