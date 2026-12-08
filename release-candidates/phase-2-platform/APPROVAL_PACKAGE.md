# Phase 2 platform — production approval package

Each entry is a database change prepared for Phase 2 that waits for the owner's separate approval.
Nothing listed here has been applied to the live database.

| # | Change | Requirement | Candidate | Isolated result | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Account-synchronized preferences (`member_layout_preferences`): Home section order and visibility, phone bar shortcuts, computer top bar links, More menu order and Pinned Favorites — one row per member | Phase 2 #2 Navigation, #3 Homepage, #4 Appearance & Layout | `release-candidates/account-layout-preferences` | Dec 8 2026: 25/25 checks, rollback and re-apply proven on a throwaway database | Awaiting owner approval; two-device browser check still to run in the isolated draft. Until applied, all of these are kept on the device only (temporary) |
| 2 | Listing availability correction: `search_marketplace` leaves out listings closed by a sale, accepted offer, auction or trade and listings with no stock left | Platform-wide correction (owner instruction Dec 8 22:10 UTC); Phase 2 #5 Smart Search "accurate real-time listing availability" | `release-candidates/listing-availability` | Dec 8 2026: 37/37 checks; rehearsal copies match the live functions by hash; rollback restores the live search byte for byte | Awaiting owner approval. Until applied, the app rechecks every search result itself, so closed items are already left out in Preview. Changes no listing, order or money record |

Applying any entry also needs the matching app setting and a publication, each listed in the candidate's README.

## Not yet prepared (listed so they are not forgotten)

- PB Hub wording in database-produced messages: refusal and notice texts written by live database functions still say "PB Store" (owner rename Dec 8 22:32 UTC). Needs a candidate that changes wording only, with a rehearsal proving the rules themselves are unchanged. No candidate exists yet; nothing applied.
- Recently Added first-published date (owner instruction Dec 8 22:47 UTC): keeps the original date when a seller cancels an unsold listing and reposts the same product within the look-back period; restocks and new products count as new. See docs/development/recently-added-repost-investigation.md. No candidate exists yet; nothing applied.
