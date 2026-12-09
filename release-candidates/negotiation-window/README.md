# Negotiation window (Marketplace counteroffers)

Owner rules, Dec 9 2026: the seller's first counteroffer starts one 30-minute window for the whole negotiation;
later counteroffers never restart or extend it; the buyer has three counteroffers after that first counter (the
original offer is not one of them); when the window runs out the offer expires and both sides are told.

- `schema.sql` replaces `seller_counter_listing_offer` and `buyer_counter_listing_offer` and adds the service-only
  `expire_listing_negotiations`. No table, column, policy or grant changes: the window start and the number of
  buyer counteroffers are read from the permanent `offer_history`.
- `run.sh` rehearses on a throwaway local Postgres built from the structure-only snapshot, with the live offer
  steps applied first, and checks the replaced steps against `live-hashes.txt` (read from the live database).
- `rollback.sql` puts the two steps back byte-for-byte and removes the added step. It removes no record.
- The scheduled job `/api/public/hooks/expire-offers` calls `expire_listing_negotiations`.
