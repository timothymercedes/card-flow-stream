# Proposed live database protection (not applied yet)

**What it changes**

- A seller can no longer mark their own order **delivered** or **refunded**, undo either one, or write delivery, carrier-scan or refund records. Delivery comes only from carrier tracking or the buyer's confirmation; refunds only from the confirmed Stripe refund.
- A seller can no longer change a listing's **current bid, top bidder, sold count, sold status, or closed/winner details**, and cannot create a listing that starts with them. The starting bid locks once bidding begins, and stock cannot go below the number already sold.
- The same applies to an admin or owner acting on **their own** sale. Admin tools on other sellers' orders are unchanged.

**What stays the same**

Marking an order shipped with tracking, item verification, editing title/price/photos/stock, removing and reposting listings, real bids, paid sales, carrier delivery updates, buyer confirmation and confirmed refunds.

**How it was tested**

39 checks on a throwaway copy of the database, none on your live data: 28 blocked attempts and 11 actions that must keep working. All passed, and the undo script was confirmed to restore today's behaviour.

**Your live data today**

7 orders, none marked delivered or refunded without proof, and no listing with a bid or sold figure that doesn't match real bids and paid orders, so nothing existing is affected.

**Undo**

One short script removes the protection completely.
