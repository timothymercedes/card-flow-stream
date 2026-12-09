# Phase 2 platform — production approval package

Each entry is a database change prepared for Phase 2 that waits for the owner's separate approval.
Nothing listed here has been applied to the live database.

| # | Change | Requirement | Candidate | Isolated result | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Member account sync (`member_synced_state`, `member_saved_items`): Home section order and visibility, phone bar, computer top bar, More menu order, Pinned Favorites, private Saved Center collections, recent searches, Your Activity history, and private bookmarks for PB Hub, PB Bazaar, Vault, PB Trade, Community posts and Reels | Phase 2 #2, #3, #4, #5, #12, #16 | `release-candidates/member-account-sync` (replaces `account-layout-preferences`) | Dec 8 2026 23:38 UTC: 34/34 database checks; the app's own saving code run through a real data API on the throwaway database 47/47 (before approval, applied, closed, reopened); existing permissions and functions unchanged; record-preserving recovery proven; rollback and re-apply pass | **APPROVED and APPLIED Dec 8 2026 23:48 UTC** (drizzle/migrations/0144 and 0145). Verified in two separate signed-in browsers: pins in both directions; PB Bazaar save, list, open and remove. Still owed: native apps; post and Reel save buttons seen in a browser |
| 2 | Listing availability correction: `search_marketplace` leaves out listings closed by a sale, accepted offer, auction or trade and listings with no stock left | Platform-wide correction (owner instruction Dec 8 22:10 UTC); Phase 2 #5 Smart Search "accurate real-time listing availability" | `release-candidates/listing-availability` | Dec 8 2026: 37/37 checks; rehearsal copies match the live functions by hash; rollback restores the live search byte for byte | Awaiting owner approval. Until applied, the app rechecks every search result itself, so closed items are already left out in Preview. Changes no listing, order or money record |

Applying any entry also needs the matching app setting and a publication, each listed in the candidate's README.

## Not yet prepared (listed so they are not forgotten)

- PB Hub wording in database-produced messages: refusal and notice texts written by live database functions still say "PB Store" (owner rename Dec 8 22:32 UTC). Needs a candidate that changes wording only, with a rehearsal proving the rules themselves are unchanged. No candidate exists yet; nothing applied.
- Recently Added first-published date (owner instruction Dec 8 22:47 UTC): keeps the original date when a seller cancels an unsold listing and reposts the same product within the look-back period; restocks and new products count as new. See docs/development/recently-added-repost-investigation.md. No candidate exists yet; nothing applied.

## Entry — Group Messaging (prepared Dec 9 2026, 01:45 UTC) — APPROVED BY THE OWNER AND APPLIED Dec 9 01:48 UTC as 0152_group_messaging

- Package: `release-candidates/group-messaging/` (`schema.sql`; switch-off `recovery.sql` / `recovery-undo.sql`; rehearsal-only `rollback.sql`).
- Adds only new tables and steps for group chats (groups, members, messages, reactions, staff-only message history, size limit, who-can-invite-me choice). No existing table, rule, payment or order record is changed.
- Rehearsal: 4 before-approval checks, 109 applied, 3 closed, 2 reopened, 16 database checks, existing permissions unchanged, recovery, rollback and re-apply all pass.
- Live updates carry messages and memberships only; reactions and history are never published.

## Entry — Messaging rules (prepared Dec 9 2026, 02:55 UTC) — AWAITING OWNER APPROVAL
Files: `release-candidates/messaging-rules/` (`schema.sql` to apply, `recovery.sql` production undo, `recovery-undo.sql`, `rollback.sql` rehearsal only, `run.sh`, `rehearsal-output.txt`).
What it changes in the live database:
- Four existing steps, time limit only: private message edit and group message edit from 15 minutes to 180 seconds; private message unsend and a member's own group message unsend limited to 180 seconds (group owners and administrators can still remove another member's message at any time).
- One new table, `message_hidden_for_me` (Delete for me): a member's own list; own rows only; visitors have no access; 5,000 entries per member.
- One new column `chat_group_members.last_delivered_at` and two functions for group delivery and read marks; a read time is given only when both members share read receipts.
- Members' read permission on group membership rows narrowed to the eight public columns (each member's own mute, archive, delivery and read times are no longer readable by other members).
What it does not touch: no message, history, evidence, order, payment or balance record; no other table, rule, trigger or function (fingerprints equal before and after).
Evidence (throwaway database, never the shared one): 61 checks through a real data API as members, a stranger and a visitor, plus 17 database checks; the four steps in the rehearsal were proven byte-for-byte equal to the ones live today before the change, and again after `recovery.sql`; closing and reopening kept every record; rollback returns an empty rehearsal exactly to the start; the candidate re-applies.
Dependencies: Group Messaging (0152) applied. Backup: owner confirmed a backup under 24 hours old on Dec 8 23:48 UTC. Recovery: `recovery.sql` (keeps every record).
