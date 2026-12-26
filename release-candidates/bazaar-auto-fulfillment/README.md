# PB Bazaar automatic supplier fulfillment

Owner direction, Dec 25 2026. APPLIED LIVE Dec 26 2026 as migration 0291, Owner-approved and byte-identical to schema.sql. Migration 0292 adds three foreign-key lookup indexes. Applying it switches no buying or paying on.

## What it adds
Seven tables (control, control history, supplier switches, supplier checks, supplier orders, supplier payments,
exceptions) and twenty-two functions. It replaces no live function and changes no existing row or constraint.

## What the database guarantees once it is on
- One supplier order per paid order and supplier; one supplier payment per supplier order, ever.
- No supplier payment while paused, above the per-order limit, above the 24-hour limit, after a price increase beyond
  the allowed percentage, below the minimum profit, for a supplier whose payment ability was not verified in the last
  7 days, for a different amount than a payment already started, or for an order that is cancelled or has a refund under way
  or done. Such an order is also never sent to the supplier in the first place.
- Only real orders are bought. A test order is never sent to a supplier.
- Every refusal is kept once as an exception until the Owner resolves it. Orders the automation cannot take (two
  suppliers in one order, a supplier that is not switched on, no recorded cost) stay in manual approval.
- Customers are told when their order ships and when it is delivered; a failed notice never blocks the shipment.

## Owner-approved values — Dec 26 2026
Per order $150; rolling 24 hours $2,000; supplier increase at most 5% AND $2; net profit at least 10% AND $1.
The additional rules and confirmed-cost fields are applied as 0293 (`../bazaar-fulfillment-limits`), and all six initial
settings were saved separately with an Owner-attributed history line. Buying/paying still remain off.
The original schema's $50/$200/5%/$0 defaults remain verbatim for historical rehearsal evidence.

## Rehearsal
`bash run.sh` builds a throwaway local database (structure snapshot, the live real-payments package 0285 and its
repair 0286), applies schema.sql and runs scenarios.sql. Result: ALL 195 CHECKS PASSED (rehearsal-output.txt),
including two simultaneous payments under one limit and three simultaneous attempts to take one order.

## Order to switch on (each step is the Owner's)
1. DONE: Owner approved and schema.sql applied Dec 26 2026. The dashboard is now available; buying and paying remain off.
2. Publish, then create the schedule for /api/public/hooks/bazaar-auto-fulfill and add it to EXPECTED_INTERVAL_MINUTES.
3. On the Owner page: check the supplier, switch on buying, then paying, set the limits, switch automatic buying on.

## Switching off
Production: recovery.sql (keeps every record; reversed by recovery-undo.sql). rollback.sql is rehearsal-only and
refuses to run once any record exists.

## Not covered
- Shopify items: the store belongs to a supplier and the app only reads its catalog, stock and shipping prices.
  Their orders stay manual until that supplier gives ordering and payment access.
- Orders with items from two suppliers stay manual (one shipment record per order today).
- No real CJ order or payment has been made. Whether the CJ account may pay from its balance is proven only by the
  first real payment; a refusal is recorded as an exception and switches nothing else off.

## Activation verification — Dec 26 2026
The two live dependency hashes still match live-hashes.txt. Desktop and phone-sized signed-in browser checks showed the Owner controls and money summary, with no pending-approval screen. Existing 195-check rehearsal reused; no SQL body changed. CJ diagnostic: connected, orders supported, balance $0.00, paying unavailable. Shopify diagnostic: catalog-only connection, ordering and payment unavailable. No supplier order or payment made. Dec 26 follow-up: all six Owner-approved spending limits are saved; the funded/verified supplier connection, publication and scheduled activation remain pending. See ../bazaar-fulfillment-limits.
