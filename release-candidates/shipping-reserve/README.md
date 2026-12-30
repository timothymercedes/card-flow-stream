# SUPERSEDED Dec 30 2026 — DO NOT APPLY

The Owner ruled that shipping money is protected and never withdrawable. This package adds Owner withdrawals of shipping funds (`request_shipping_reserve_withdrawal`, `set_shipping_reserve_withdrawals`, `platform_payouts.fund`), so it conflicts with that rule and must not be applied. The live Shipping Reserve screen now reads the permanent `shipping_ledger` instead (src/lib/shippingReserve.server.ts). Kept for history only.

# Shipping Reserve (candidate, NOT applied live)

Owner reporting and Owner-only withdrawals for Marketplace and Live shipping money. It adds no new money ledger.

Needs, in order: `shipping-margin-revenue`, `local-pickup-protection` (seller debt ledger), `shipping-shortfall-recovery`.

## What it adds
- `platform_payouts.fund` (`general` or `shipping_reserve`), default `general`. Existing rows and the general withdrawal are unchanged.
- `shipping_reserve_settings` (withdrawals OFF as installed) with a permanent history; `set_shipping_reserve_withdrawals` is Owner only.
- `admin_shipping_reserve_entries(since, until)`: one line per order and label kind, Owner only.
- `admin_shipping_reserve_position()`: balances as of today, Owner only.
- `request_shipping_reserve_withdrawal`: Owner only, refused while off, refused above the available amount, one at a time.

## Accounting rules proven by `run.sh` (39 checks)
- Every line satisfies: collected - label cost + recovered = earned - label money still out + not yet recognised.
- The lines add up to the existing Owner Finance shipping report, and the earnings ledger agrees with the rules.
- A seller recovery lowers label money still out and adds nothing to earnings (ledger fingerprint unchanged).
- Unshipped, on-hold, disputed, held-from-seller and due-back amounts are never available; test labels never enter a balance.
- Available = earned - on hold - label money still out - withdrawals, never below zero and never above the overall platform balance, so the same money cannot leave twice through the general balance.
- Sellers, Admins and visitors can read or do nothing.

## Undo
- Production: `recovery.sql` (withdrawals off, entry points revoked, every record kept); reverse with `recovery-undo.sql`.
- `rollback.sql` is rehearsal-only and refuses to run once a record exists.

Not included: PB Bazaar supplier shipping, the Company Protection Reserve, any change to shipping prices, combined shipping, signature confirmation or insurance.

## Team test records (`team-test-seed.sql`, proven by `seed-check.sh`, 7 checks)
For the team test copy ONLY, after at least 12 paid test orders with shipping exist: `psql -v team_test_copy=yes -f team-test-seed.sql`.
It creates no orders or payments. It records label costs against those orders and lets the real steps run: surplus,
a pending package, shortfalls (owed, inside the dispute time, disputed, partly decided), a carrier adjustment, two label
refunds, the earnings release (recovery, hold) and a corrected deduction. It refuses without the confirmation, when label
records it did not make exist, when it already ran, and while withdrawals are on. Labels are entered as the kind the
balance counts so every indicator fills — the reason it must never be run on the production database.
