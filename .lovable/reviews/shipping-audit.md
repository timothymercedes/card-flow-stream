# PullBid Live — Shipping audit (Nov 30, 2026)

**New Shippo key:** saved, working, **test mode**. Carriers available: USPS, UPS, FedEx, DHL Express, plus Canada Post and European carriers. No labels were bought.

**BOGO Shipping:** not used anywhere. PB Bazaar ships through its suppliers (CJ and Shopify stores), who quote and ship the items themselves. Nothing to replace, and I won't touch it.

## What each division does today

| Division | Shipping price | Labels & tracking |
|---|---|---|
| Live auctions / streams | Host sets a flat price (seller cap applies) | Seller can buy a Shippo label |
| Marketplace Buy Now | Shippo estimate or listing price | Seller can buy a Shippo label |
| Offers | Listing's flat shipping price | Seller can buy a Shippo label |
| PB Store | Same as Marketplace | Same as Marketplace |
| Trades | Free; each person types in their own tracking | No labels |
| PB Bazaar | Supplier's live shipping quote | Supplier ships; tracking entered by hand |
| Multi-seller cart | Separate order per seller, shipping added up | One label per order |

All of these already run through **one** Shippo setup, so no duplicate shipping system needs replacing.

## Problems found
1. **Insurance isn't really bought.** The app marks it "active" but never asks Shippo for coverage. No automatic rule for items $100+.
2. **No signature confirmation** is ever requested.
3. **No address check** before rates or labels.
4. **Unused labels can't be refunded**; buying a replacement just charges again.
5. **Tracking updates can be replayed or arrive out of order** and move an order backwards (e.g. "delivered" back to "in transit").
6. Sellers' rates use preset box sizes, not the real weight/size of the package.
7. Offers, live wins and cart use stored flat prices, not a fresh carrier quote.
8. Trades have no labels, only typed-in tracking.
9. Admin has no single shipments view and no Shippo connection status.

## Proposed build order (all in test mode, additive only)
- **Batch A — safety:** fix #5, real insurance + signature for $100+ packages, address check, unused-label refunds, real package weight/size on labels.
- **Batch B — dashboards:** admin "All shipments" view with Shippo status; Seller Hub shipping history.
- **Batch C — trades:** two labels per trade, both tracked, trade completes after both deliveries.
- **Batch D — checkout rates:** live carrier quotes for offers, live and cart.
