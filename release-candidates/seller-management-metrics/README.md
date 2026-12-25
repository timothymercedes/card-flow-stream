# Seller performance aggregate — unapplied
The database computes each caller's ratings and recorded completion/shipping/cancellation percentages over all their rows. SECURITY INVOKER and seller_id=auth.uid() preserve existing access. No new table, money change or record change. Unavailable metrics stay null. UI fails visibly to unavailable until this function is separately approved and applied. Response-time, dispute-rate and historical-trend methodologies are not invented. Rehearsed Dec 25 2026: 3 checks passed (guest refusal, seller empty data, other-member isolation). This is not a populated-metric or production verification; do not apply as part of Live payment release.


Applied Dec 25 2026 20:57 UTC with Owner approval as drizzle/migrations/0289_seller_management_metrics.sql.
