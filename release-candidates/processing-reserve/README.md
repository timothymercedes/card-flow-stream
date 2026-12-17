# Processing Reserve Account — APPLIED LIVE Dec 17 2026 (migration 0258, Owner-approved, body identical to apply.sql)

Owner request: a dedicated Processing Reserve in Owner Finance. Buyer-paid card processing goes in, Stripe's real processing
deductions come out, and the two are reconciled. Stripe has no separate balance PullBid can deduct fees from, so this is an
internal ledger reconciled against Stripe's actual deductions (balance transactions).

## What apply.sql adds
- `processing_reserve_ledger`: permanent lines (collected, expense, refund, funding, adjustment), real and test money apart.
  No line can be changed, removed or emptied by anyone; a mistake is corrected with a new adjustment line.
- `processing_reserve_record` (server only): one line per payment and kind. A combined Smart Checkout payment is one payment,
  so its fixed charge enters once; a retry or redelivered notice adds nothing.
- `owner_processing_reserve_fund` / `owner_processing_reserve_adjust` (Owner only, written reason, once per request).
- `owner_processing_reserve_position` (Owner only): collected, pending, available, processing expenses, refunds, adjustments,
  Owner funding, balance, surplus and shortfall. Balance = collected − expenses + refunds + adjustments + funding.

## What it does not do
No fee, rate, order, payment, seller balance, tax record, Founder record or company revenue line is read or changed, and no
money moves. Nothing is recorded until the payment steps are connected, which is a later step with its own approval; who
pays processing does not change.

## Rehearsal
`run.sh` on a throwaway PostgreSQL 17: ALL PASS, 14 checks (rehearsal-output.txt), including six simultaneous deliveries of
one payment (exactly one line) and a fingerprint proving the other accounts are untouched.

## Undo
Production: `recovery.sql` closes the entry points and keeps every line. `rollback.sql` is rehearsal-only and refuses once a line exists.
