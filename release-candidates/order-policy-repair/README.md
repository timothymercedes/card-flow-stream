**APPLIED LIVE Dec 29 2026 (migration 0297, Owner-authorized, body identical to apply.sql; live preflight fingerprints matched immediately before).**

# Order save repair (shipping blocker) — rehearsed, NOT applied

**Problem on the live site.** Every browser update of an order is refused with `infinite recursion detected in policy for relation "orders"` (confirmed again Dec 29 2026 20:22 UTC with a no-op update of an order id that does not exist; no record changed). Sellers cannot save shipment progress, and buyers cannot correct an unpaid order's address.

**Cause (reproduced).** Two UPDATE rules on `orders` re-read `orders` inside themselves. That worked until the read rule "Order participants view" was rewritten with `(SELECT auth.uid())` in migration 0232 (team_testing_consolidation): the inner read now needs its own rule expansion while `orders` is already being expanded, and PostgreSQL stops. A scan of all 193 live rules that contain a sub-select found this loop on `orders` UPDATE only; no other table is affected.

**Repair (`apply.sql`).** The same comparisons with the stored row are made by two helpers, `orders_seller_update_keeps` and `orders_buyer_update_keeps`, which read the stored row once outside the rule system and answer only about the caller's own order. Every value the old rules pinned stays pinned (seller, buyer, amount, commission, payout amount, refunded amount, charge reference, payment status; for buyers payment status, paid time, amount, seller, status). The third rule, "Sellers set shipment verification", allowed any seller change by itself and is tightened to the same check. No record, grant, trigger, read rule or other table changes.

**Evidence (`bash run.sh`, throwaway local database, run as a signed-in member, not as the database owner).**
- The practice rules are the live rules: `preflight.sql` passes with the fingerprints read from live (UPDATE rules `e7307f0b…`, read rules `102ff7ea…`, eight order guards `701b0630…`).
- Before the repair: 3 cases reproduce the exact live error (seller save, buyer address save, update of a missing order).
- After: 32 cases. Seller saves, ships with tracking and records package milestones; buyer corrects an unpaid address. Refused: price, buyer, commission, payout amount, payment status (also through the shipment rule), refund amount, delivered status, carrier delivery, payout hold, payout sent, eligibility, charge reference, shipping snapshot, buyer address; buyer paid-address change, price, marking paid, tracking; an unrelated member; staff who are not a party; a staff member marking their own sale refunded or changing their own commission; the helper answering about someone else's order.
- After `rollback.sql`: the original rules and the original failure return.
- `../owner-approval-dec29/combined.sh` proves it together with the overdue-case change.

**Preflight on live:** `preflight.sql` with `update_rules_md5=e7307f0b6fe53af826fcbf3347b62047`, `select_rules_md5=102ff7ea32ba2eeabc46555e855d21e2`, `guards_md5=701b0630afb644abc3624b61100ce252`; every row must say ok.
**After applying:** `live-noop-check.py` must stop returning 42P17, then one real seller confirms a save on their own order.
**Undo:** `rollback.sql` restores the three rules exactly and removes the helpers; no record changes; it brings the save failure back.

**Not proven here:** label purchase, package scan, refunds and payouts run on the server and do not pass through these rules; they were not exercised against real providers.
