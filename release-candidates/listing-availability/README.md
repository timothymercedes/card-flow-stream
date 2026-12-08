# Listing availability correction (candidate — not applied)

## What was wrong
A listing that closes through an accepted offer, a trade or an auction keeps `auction_status = 'active'`; closing is recorded
in `closed_at` / `closed_by` / `closed_winner_id`, and a sold-out listing is recorded in `sold_count`. The public search
(`search_marketplace`) checks visibility, expiry and status but not those fields, so closed and sold-out listings were still
returned to Marketplace, Smart Search (both scopes), Discover, department pages and the recommendation rows built on it.
Dark Dugtrio is one example (closed by an accepted offer on Dec 7 2026); the fault applies to every such listing.

Buying was never possible: the existing database rules refuse orders, offers and bids on a closed listing
(`listing_guard_order`, `listing_reject_if_closed`, `validate_order_inventory`). The fault was what people were shown.

## What this candidate changes
`schema.sql` replaces `public.search_marketplace` with the same function plus one condition:
`closed_at IS NULL AND sold_count < quantity`. Signature, grants and every other rule are unchanged.
`rollback.sql` restores today's live function byte for byte.

No listing, order, offer or money record is read for change or modified. Dark Dugtrio is not touched.

## Evidence (`bash run.sh`, throwaway local Postgres built from the structure snapshot; the live database is never contacted)
- The rehearsal's copies of the search and of the refusal rule match the live site by hash.
- BEFORE: the fault is reproduced (held, sold-out, auction-sold and traded items returned).
- AFTER and REAPPLIED: only open items are returned to guests and members, in keyword search, Buy Now and auction
  filters and department pages; totals match; a released hold becomes searchable again.
- In every phase orders, offers and bids on closed items are refused with "This listing has already sold".
- Rollback restores the live function (hash equal); grants unchanged.

## Until it is applied
The app rechecks every search result against fresh availability (`src/lib/listingAvailability.ts`,
`marketplaceSearch.ts`, `categoryShoppingData.ts`), so closed items are already left out in Preview. That costs one extra
small read per results page and makes page counts approximate; applying this candidate removes both.
