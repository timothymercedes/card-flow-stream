# Phase 2 platform — production approval package

Each entry is a database change prepared for Phase 2 that waits for the owner's separate approval.
Nothing listed here has been applied to the live database.

| # | Change | Requirement | Candidate | Isolated result | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Member account sync (`member_synced_state`, `member_saved_items`): Home section order and visibility, phone bar, computer top bar, More menu order, Pinned Favorites, private Saved Center collections, recent searches, Your Activity history, and private bookmarks for PB Hub, PB Bazaar, Vault, PB Trade, Community posts and Reels | Phase 2 #2, #3, #4, #5, #12, #16 | `release-candidates/member-account-sync` (replaces `account-layout-preferences`) | Dec 8 2026 23:38 UTC: 34/34 database checks; the app's own saving code run through a real data API on the throwaway database 47/47 (before approval, applied, closed, reopened); existing permissions and functions unchanged; record-preserving recovery proven; rollback and re-apply pass | Fully developed and tested in isolation for layouts, pins, collections, searches and history — awaiting owner approval (no setting or code change needed after applying). Bookmark storage tested; its buttons and lists are not built yet. Two-device check on real browsers and native apps still owed after applying |
| 2 | Listing availability correction: `search_marketplace` leaves out listings closed by a sale, accepted offer, auction or trade and listings with no stock left | Platform-wide correction (owner instruction Dec 8 22:10 UTC); Phase 2 #5 Smart Search "accurate real-time listing availability" | `release-candidates/listing-availability` | Dec 8 2026: 37/37 checks; rehearsal copies match the live functions by hash; rollback restores the live search byte for byte | Awaiting owner approval. Until applied, the app rechecks every search result itself, so closed items are already left out in Preview. Changes no listing, order or money record |

Applying any entry also needs the matching app setting and a publication, each listed in the candidate's README.

## Not yet prepared (listed so they are not forgotten)

- PB Hub wording in database-produced messages: refusal and notice texts written by live database functions still say "PB Store" (owner rename Dec 8 22:32 UTC). Needs a candidate that changes wording only, with a rehearsal proving the rules themselves are unchanged. No candidate exists yet; nothing applied.
- Recently Added first-published date (owner instruction Dec 8 22:47 UTC): keeps the original date when a seller cancels an unsold listing and reposts the same product within the look-back period; restocks and new products count as new. See docs/development/recently-added-repost-investigation.md. No candidate exists yet; nothing applied.
