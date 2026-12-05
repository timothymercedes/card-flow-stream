# Communication Improvements: Assessment and Plan

Status: plan only. Nothing was built, no database or policy was changed, no package installed, nothing published. Stripe stays in Test Mode and seller sales stay locked. Everything below under "current state" was read from the code and the live database in this review (read-only).

## 1. Already implemented

Private messages
- One-to-one text messages (up to 2,000 characters) with live updates, an unread flag, and a message-request step with an optional intro before a chat opens.
- Server limit of 60 messages per minute per sender.
- Personal block list (used in live shows, feed, communities, stories, personal profiles). Staff cannot be blocked.

Live show chat
- Public chat plus two private staff channels (mods only, host + mods), a separate moderator chat, seller announcements, system and hype messages.
- Hosts can assign and remove moderators; moderator rights are re-checked on the server on every use.
- Mute, timeout, ban, unmute, unban actions, written to an append-only action list (no edit or delete allowed on it).
- Slow mode setting per show (0-300 seconds), a server limit of 30 chat messages per minute, impersonation protection.
- Report dialog and per-viewer block inside the show. Chat rows are kept (894 today); nobody can edit or delete them.

Notifications
- In-app bell with live updates.
- Preferences screen: in-app / push / email switches, six categories (live, bids, orders, social, seller, system), quiet hours with time zone.
- Browser/PWA push is wired (service worker, keys present). Phone-app push is wired through Firebase for iOS and Android (credential present).
- "Seller is live" alerts to followers (per-follow switch, max one per 10 minutes), show reminders (24h / 1h / live) by push, bell and email, and auction-ending push.
- Email sending through the managed mail service, with an unsubscribe-token table.

Moderation and audit
- Report queues with categories, severity, assignment and resolution; private evidence storage; staff action log; owner-only log of staff views of private pages; feed posts already have soft-delete, edit history and a retain-until date (a pattern to reuse).

## 2. Partially implemented (confirmed gaps)

- Message requests and blocks are enforced only on screen. The database accepts a message from any signed-in user to any other, so a blocked or declined person can still send by bypassing the screen.
- The "mark as read" permission lets the recipient change any field of a received message, including its text. This is an evidence-integrity gap.
- New-message bell notices are created from the sender's browser, but the database rule only lets members create notices for themselves, so these are likely refused for ordinary members. Not confirmed with a two-account test.
- Mute / timeout / ban and slow mode are enforced in the viewer's screen only; the database does not refuse a muted or banned person's chat message.
- Push and email fire only for live/reminder/auction events. Nothing is sent for messages, replies, mentions, comments or reactions.
- Preferences are per category, not per event, and "Email" is one switch. No per-conversation mute.
- Phone push: the code and credential exist, but only one device is registered in total and delivery on a real iPhone/Android has never been verified here. iOS also needs the Apple push key loaded in Firebase, which I cannot see from here.
- Two separate report tables exist; "message" is a valid report type but the message screens have no report button.
- Read status is a single yes/no with no privacy switch and no delivered state.

## 3. Missing

Private messages: SMS; emoji reactions; edit; delete/unsend; conversation mute; themes/backgrounds; attachments (photo, video, document); voice messages; history search; links to orders, listings, offers and auctions; spam/scam and suspicious-link checks; online/last-active status; typing and recording indicators.

Live chat: reactions on comments; reply-to; @mentions with notices; pinned comments; removing a single comment; photo sharing; chat-history search; a viewable moderation log screen; report routing to the host/mods.

Both: a revision/deletion evidence record, a retention schedule with expiry, and logged staff access to message evidence.

## 4. Dependencies and risks

- Preview and the live site share one database. Every schema or policy change lands on the live site immediately and needs your explicit approval, a rollback script and an isolated rehearsal first.
- The three enforcement gaps in section 2 should be closed before adding features; otherwise attachments, replies and mentions inherit the block bypass.
- Realtime broadcasts whole rows. "Unsend" must move content out of the broadcast row, or deleted text still reaches open screens.
- Evidence retention conflicts with privacy-deletion rights. Account deletion already touches chat tables and must be reconciled with any legal hold.
- The live show screen is one very large file (7,000+ lines); chat changes there carry regression risk for auctions. Chat should be touched without altering auction, bid or payment code.
- The app server has short time limits and no file-scanning ability; malware scanning needs an outside service.
- Notification volume: chat-driven push can spam users and trip Apple/Google limits without batching and caps.

## 5. Recommended order (each stage is separately approvable)

1. Safety base: enforce requests, blocks, mute/ban and slow mode in the database; restrict "mark read" to the read flag; move notice creation to the server.
2. Evidence layer: append-only revisions, deletion events, report links, staff access log, retention fields and expiry job (off until you approve the schedule).
3. Message basics: edit, unsend, reactions, emoji-only display, mute conversation, block and report from the chat, delivered/read status with a privacy switch (if either side turns receipts off, neither sees "read").
4. Notification fan-out: push and email for messages, replies, mentions, reactions; per-event and per-channel preferences; quiet hours; one-click email unsubscribe; batching and caps.
5. Live chat: remove comment, replies, mentions, pins, reactions, moderation log screen, report routing, searchable history for host/mods.
6. Attachments and voice messages (private storage, short-lived links, type/size limits).
7. Transaction context (order, listing, offer, auction cards in the chat; tracking visible to buyer and seller only) and history search.
8. Presence, typing/recording indicators, themes.
9. Scam and link protection: rules first (link warnings, new-account limits, repeated-text limits), optional AI review later.
10. SMS, last, because it depends on outside registration.

## 6. External services, credentials and ongoing costs

- Browser/PWA push: nothing new. On iPhone it only works after the user installs the site to the home screen.
- iOS/Android push: existing Firebase credential; requires the Apple push key in Firebase, the Apple developer membership (about $99/year) and real store or test builds. Firebase messaging itself is free. Delivery cannot be claimed until tested on real devices.
- Email: existing managed mail service; cost depends on volume and plan. A postal address and sender identity are still outstanding from the launch work.
- SMS: not present. Needs a provider such as Twilio (account, API key, phone number), US carrier registration (weeks of lead time), consent capture and STOP/HELP handling. Rough cost: under 1 cent per US text plus carrier fees, a monthly number fee and registration fees; confirm current pricing before committing. Phone number and verified flag already exist on profiles.
- Malware scanning: needs a paid scanning service (per-file pricing). Without one, the safe fallback is a strict allowlist, size caps, image re-encoding and no executable or archive types.
- Storage and bandwidth for photos, video and voice grow with usage and add Lovable Cloud running cost. Recommended caps: photos 10 MB, documents 10 MB (PDF only), video 50 MB, voice 2 minutes.
- Optional AI scam review would use the built-in AI gateway (usage-based).

## 7. Items needing database, schema or security-policy changes

Needs changes: stage 1 (policies and triggers), stage 2 (new evidence tables, retention), stage 3 (new columns/tables for edits, reactions, receipts, mutes), stage 4 (preference columns, SMS consent, notice queue), stage 5 (reply, pin, removal fields, server enforcement), stage 6 (private storage buckets and access rules), stage 7 (context link fields, search index), stage 8 (privacy settings; presence itself can use live channels with no table), stage 9 (rate-limit counters, link flags), stage 10 (SMS consent and delivery log).

No database change: emoji-only display, typing/recording indicators over live channels, theme choice if kept per device (a synced theme needs one small table).

## 8. Realistic testing

- Database rules: an isolated copy with scripted checks for each rule (blocked sender refused, muted viewer refused, recipient cannot alter text, ordinary user cannot read evidence, staff reads are logged, rollback and reapply). Reuses the harness already built for the auction and safety changes.
- Two signed-in test accounts in the preview for message, receipt, block, report, edit/unsend and live-chat flows, on desktop and phone widths. No invented activity on real accounts.
- Push: one real iPhone and one real Android build plus one desktop browser; cannot be simulated here.
- Email: test sends to owned addresses, unsubscribe link, quiet hours.
- SMS: provider test numbers first, then a real handset after registration.
- Attachments: wrong type, oversize, renamed executable, link sharing by a non-participant.
- Not repeated: the 128-page tour, checkout tests and full suite from Dec 5 are current; only suites touching changed files rerun.

## Decisions that need the owner

1. Retention schedule. Suggested starting point for approval: messages and live chat 24 months after last activity; edit/deletion evidence 24 months; anything attached to an open report, dispute or chargeback kept until 12 months after it closes; attachments same as their message; staff access logs 36 months. These are business/legal choices and may need legal review.
2. Which staff roles may read private-message evidence, and whether a report or dispute must exist first (recommended: yes, with a written reason logged).
3. Edit window (suggested 15 minutes) and whether unsend is allowed at any time.
4. Whether SMS is worth the registration and cost now.
5. Whether to pay for file scanning or accept the allowlist fallback.
6. Whether live-chat photo sharing is host-approved per show (recommended: off by default).

## Technical details

- Current tables: direct_messages, message_requests, chat_messages, stream_mod_messages, stream_moderators, stream_chat_actions, user_blocks, notifications, notification_preferences, push_subscriptions, follows (notify flags), show_bookmarks (notify flags), moderation_reports, user_reports, moderation_evidence, admin_action_log, staff_private_access_log.
- direct_messages: INSERT policy checks only sender = caller; validate trigger runs on INSERT only and checks length and rate, not user_blocks or message_requests; UPDATE policy is recipient-only with no column restriction; no DELETE policy.
- direct_messages_validate keeps a current_user-based bypass gated by a session setting; review it in stage 1 under the same rule used for the auction work.
- chat_messages: validate trigger does not consult stream_chat_actions or chat_slow_mode_sec; no UPDATE/DELETE policy.
- notifications INSERT policy: caller = target or admin; cross-user notices need a server path (notify_user is now service-only after migration 0128).
- Push send path (sendPushToUsers) already honors category switches and quiet hours; fan-out for message events should reuse it from server handlers, not database triggers.
- Unsend design: content moves to a service-only evidence table in the same transaction; the visible row keeps only a "removed" marker so realtime never rebroadcasts the text.
- Evidence tables: insert-only, no client grants, read through a server function that writes to an access log before returning rows.
