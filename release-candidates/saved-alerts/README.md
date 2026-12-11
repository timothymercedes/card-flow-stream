# Saved Center alerts (review candidate — NOT applied to the live database)

Rehearsed Dec 11 2026: `bash release-candidates/saved-alerts/run.sh` — throwaway local Postgres, 60 checks (Dec 11 second pass: open-for-trades alert on the same trigger; `saved_auction_ending_alerts_due`, server only, called by the existing auction-ending job once applied).

## Two live defects this repairs (found Dec 11 2026, both proven in the rehearsal on exact copies of the live steps)
1. **A seller's new listing is refused** when a member with notices on has a matching wishlist entry: the wishlist step
   sends a notice kind (`wishlist_match`) the notice rules refuse, and the refusal cancels the listing.
   Live today: 0 wishlist entries with alerts on, so nobody has hit it yet.
2. **Saved-search alerts are never delivered**: that step uses the refused kind `saved_search` and swallows the error.
Both now use the accepted kind `listing`, and a refused notice can never stop a listing.

## What it adds
- Price-drop (fixed price or Buy Now, never bids) and back-in-stock alerts for hearted Marketplace items.
- One alert of each kind per member and item every 6 hours; never to the seller; never for private, closed, expired or demo items.
- Optional per item: `listing_favorites.alerts_enabled` (default on) through `set_listing_alerts`, own items only.
  The member's Notification settings still apply (in-app notices off = no alert).
- A seller's price or stock change always goes through; a notice that fails is skipped for that member only.

## Known limit
The existing rule of 60 notices per sender per hour also applies here, so on a very popular item only the first 60
members are told within the hour; the rest are told at the next change.

## App side (already in the app)
Saved Center → Marketplace: a "Price and stock alerts on/off" switch per saved item, shown only once this is applied.

## Switch off
`recovery.sql` stops the new alerts and closes the switch; the column, choices and history stay. The two repairs are
deliberately kept (restoring the old wishlist step would bring back the refused listings). Reverse: `recovery-undo.sql`.
