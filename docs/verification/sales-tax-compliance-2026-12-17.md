# Sales tax compliance audit — December 17, 2026

Environment: this project's preview (shared database, Stripe TEST account for calculations). Nothing published. No database change. No charge made.

## What was found
| Channel | Before today | Now |
|---|---|---|
| Marketplace checkout and cart total | Flat percentage per state from a table in the code; county, city and district tax ignored | Stripe Tax for the order's delivery address |
| Live auction wins, live offers, Smart Checkout | Same flat table, state only | Stripe Tax for the delivery address |
| Accepted offers, PB Store (company retail) | Same flat table through Marketplace checkout | Stripe Tax for the delivery address |
| PB Bazaar | Already Stripe Tax for the full address; checkout paused when unverified | Unchanged |
| Local Pickup | Already Stripe Tax for the seller's pickup address; stops when not set up | Unchanged |

The flat table under-charged local tax: it held 4% for New York, where the real answer for a Manhattan address is 8.875%.

## Real answers from Stripe Tax (test account, $10.00 item + $4.75 shipping), Dec 17 2026
| Delivery address | Result |
|---|---|
| 350 5th Ave, New York NY 10118 | $1.31 — New York State 4%, New York City 4.5%, Metropolitan Commuter Transportation District 0.375%, on item and shipping |
| 65 Niagara Sq, Buffalo NY 14201 | $1.29 — New York State 4%, Erie County 4.75% |
| Same Buffalo address saved as "New york" | $1.29 (full state names are read correctly) |
| 24 Eagle St, Albany NY 12207 | $1.18 — changing the address changes the tax |
| Manhattan, free shipping | $0.89 |
| Portland OR 97204 | $0.00, accepted (the tax service gives a reason other than "not registered") |
| San Francisco CA 94105 | Payment stopped: not registered to collect there |
| Washington DC 20500 | Payment stopped: not registered to collect there |
| San Juan PR 00901 | Payment stopped: not registered to collect there |
| New York, no ZIP | Payment stopped: complete shipping address needed |
| Ontario, Canada | No US sales tax (export) |

These are calculations, not payments. No end-to-end paid purchase was run per channel today, so collection, ledger recording and reconciliation per channel are NOT yet evidenced.

## PB-001002 and historical sales (this project's database)
- PB-001002 here: May 22 2026, $32.99 incl. $0.99 shipping, shipped to NY, payment status refunded, order cancelled. Sales tax recorded: $0.00, no tax source recorded. No tax was charged.
- The PB-001002 delivered by USPS this week lives in the separate Team Testing project, whose records cannot be read from here; its tax is not confirmed.
- Orders ever paid in this database: 1 — PB-001000 (May 5 2026, $10.00, live show, NY, no payment reference, later cancelled) with $0.00 tax.
- PB Bazaar: 3 paid test-mode orders: $1.43 and $0.71 test tax (New York 10118) and $0.00 (California 94105).
- Local Pickup: no paid pickups. Tax ledger entries: none.
- No customer was charged retroactively and no record was changed.

## Not done / needs the Owner or accountant
1. State registrations in the real Stripe account (none exist). Until then every real payment to a taxable state stops.
2. Product tax codes per department: every item is sent as general physical goods, so product-specific exemptions are not applied.
3. Per-county/city/district amounts are shown as names on each order; storing each line's amount and recording each paid sale in Stripe's own tax reports needs the prepared database change (release-candidates/tax-stage3), which waits for approval.
4. Remittance records and filing deadlines: nothing is filed or paid to a state by this app.
5. Partial-refund tax adjustment, coupon/discount tax treatment and duplicate-tax checks in combined checkout were not re-tested today.
6. U.S. territories: only Puerto Rico was probed (stopped, not registered).
