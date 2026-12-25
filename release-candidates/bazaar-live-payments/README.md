# PB Bazaar real payments — schema.sql APPLIED LIVE Dec 25 2026 (migration 0285), switch OFF, not published

Applied byte-for-byte with Owner approval after the three live hashes (live-hashes.txt) and the columns it reads were
rechecked. Afterwards confirmed: switch off, no history rows, members/visitors cannot read the switch, the server cannot
write it, the 4 existing orders are all test orders and unchanged in number. Steps 2-4 below are still open.

Owner direction (Dec 24 2026): PB Bazaar is to take real payments on the published site; no customer-facing test mode and
no fallback to test payments. Until this is applied and the Owner opens it, the published site says "checkout isn't open yet".

## What the database change does (schema.sql)
- `bazaar_payment_release` (one row) and `bazaar_payment_release_history`: the Owner's switch for real PB Bazaar payments.
  It starts **off**. Members, visitors and administrators cannot read or change it; the server can only read it.
- `owner_set_bazaar_live_payments(on, note)`: the only way to change the switch. Owner only with the personal staff code
  unlocked (checked in the database, so a direct call cannot skip it), note required, every change kept. The rehearsal
  uses a stand-in for the live staff code check, which is not in the snapshot.
- `owner_bazaar_payment_release()`: Owner only; the switch plus real paid orders, money received and orders waiting for payment.
- `bazaar_live_payments_enabled()`: server only.
- `bazaar_orders.environment` may be `sandbox` or `live` (today: `sandbox` only).
- Guard on `bazaar_orders` for every caller, the server included: a real order is created only while the switch is on, and
  an order never changes between test and real. Orders that already exist keep settling, shipping and refunding when the
  switch goes off, so a payment already made is never refused.
- `owner_tax_nexus_progress()` (replaced, same columns): the Tax Center's 12-month totals per state now include paid real
  PB Bazaar orders. Test orders, unpaid orders and cancelled (fully returned) orders are never counted.

Applying it changes nothing a shopper or staff member can see. It changes no existing row, and replaces no payment step:
the live stock hold and settlement steps are used unchanged (run.sh proves they are the live ones by hash).

## Rehearsal (run.sh, throwaway local database, structure snapshot) — 66 checks, all pass (rehearsal-output.txt)
Live copies proven by hash; nothing else in the database changes; Tax Center figures identical before any real sale;
rollback returns exactly to today's state; switch off by default; who can read and change it; real order refused while
closed, by the server too; test orders unchanged; an order can never change kind; live stock hold and settlement on a real
order (wrong amount refused, repeat notice harmless, stock down once); hidden test products never held for a real order;
Tax Center counts paid real orders only; closing stops new orders but accepts a payment already on its way; history
locked; production switch-off keeps every record; destructive rollback refuses once real orders exist.

Not rehearsed: a real card payment, a real refund, the real payment notice. Those can only be proven on the published site.

## The app side (already in the preview, inert until this is applied)
- One checkout engine for test and real; the address decides (bazaarCheckoutGate): published site = real only and only
  while the switch is on; every other address = test only. Any unclear answer from the database means closed.
- Sales tax: the tax service's answer goes through the Owner's state register (tax_checkout_decision), as on the other
  divisions. This now also applies to test PB Bazaar checkouts in the preview.
- Payment notices and refunds use the order's own payment account; the other kind is acknowledged and applied to nothing.
- Staff screen: Owner card to open or close real payments (personal staff code needed), and a Real/Test label per order.

## Needs the Owner's approval, each separately
1. DONE Dec 25 2026: schema.sql applied as migration 0285 (opens nothing).
2. Add two notice types to the real payment notice destination: checkout expired and refund updated. Without the first,
   an abandoned real checkout stays "waiting for payment" in the list (its stock hold still ends by itself after 30-35
   minutes). Without the second, a refund the bank confirms late is not recorded until staff retry it.
3. Publish, so the published site runs this code.
4. Open real payments (the Owner card), then one small real purchase and refund by the Owner as proof.

## Stays off, unchanged
Supplier ordering (CJ) and supplier balance spending: every real order waits for staff approval and is bought from the
supplier by hand. Automatic refunds: none.

## Undo
- Production: `recovery.sql` closes real payments and locks the Owner control; keeps every order, payment and history row.
  `recovery-undo.sql` gives the control back (still closed).
- `rollback.sql` is rehearsal-only and refuses to run once a real order exists.
