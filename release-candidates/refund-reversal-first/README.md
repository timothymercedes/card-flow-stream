# Refund recovery (Tax safeguards Stage 2) — review candidate (Dec 4 2026) — NOT applied

| File | What |
|---|---|
| `migration.sql` / `rollback.sql` | `refund_recovery_cases`: one row per buyer refund that waits on, or finished, taking back a seller's share |
| `stage2_reserve_holds.sql` / `stage2_reserve_holds_rollback.sql` | `refund_recovery_holds`: one permanent hold record per case with an amount owed, written by the database when the case is saved; `refund_recovery_owed_cents(seller, environment)` for the server |
| `scripts/refund-reversal-first/run.sh` | 18 checks on the case table |
| `scripts/refund-reversal-first/run-stage2.sh` | 35 checks on hold records incl. rollback order (`stage2_test_results.txt`) |

App code already in the held work (works without these tables; refuses instead of guessing):
- `src/lib/refundRouting.ts`, `refundDispatch.server.ts`, `refundCaseStore.server.ts` — the Refund and
  Cancel buttons read the payment from Stripe: today's destination charges keep today's refund call;
  a payment paid out by separate transfers takes the seller's share back first and only then refunds
  the buyer. Without the tables such a refund is refused with "needs staff review" and nothing is sent.
- Real-money separate-transfer refunds additionally need the server setting `SCT_LIVE_REFUNDS_RELEASED=true`.
- Tests: `src/lib/refundRouting.test.ts` (17), `src/lib/refundOrder.server.test.ts` (16).

Not done / needs a decision:
- Using an active hold to pause real seller releases (payout rules) — separate approved step; today no
  real payment uses separate transfers, so no hold can exist yet.
- Staff screen listing waiting refunds and holds (reads only) — after the tables are approved.
- No forgiveness path exists by design; a hold closes only when the case shows nothing owed.

Apply order: `migration.sql` → `stage2_reserve_holds.sql`. Rollback: reverse; both refuse while money is
still owed or a refund is unfinished.

## Stripe Test Mode run, Dec 4 2026 (fake money) — `stripe_test_mode_refund_results.txt`
`SCT_OWN_TEST_KEY=1 bun scripts/refund-reversal-first/run.ts`: 16 passed, 0 failed, 1 not reproduced
(Stripe's "refund fails later" test card did not fail within 60 s). Adds a Stripe-refused refund (disputed
charge), the app's refund router on real test payments, and platform/seller ledger checks.
Open item: nothing re-reads a refund that Stripe fails after first accepting it; acting on Stripe's signed
"refund failed" notification needs its own approval.

## Late refund failure (Dec 5 2026) — `stage2c_late_refund_failure.sql`, NOT applied
Apply order is now `migration.sql` → `stage2_reserve_holds.sql` → `stage2c_late_refund_failure.sql`; all three
are required by the held app code. Rollback in reverse.
- App: `src/lib/refundRecovery.ts` (rules), `src/lib/refundRecovery.server.ts` (re-read, alerts, re-send, sweep).
  Not connected to any schedule or Stripe notification.
- Checks: `scripts/refund-reversal-first/run-stage2c.sh` (45 PASS lines), `src/lib/refundRecovery.test.ts` (18).
- Stripe Test Mode: `bun scripts/refund-reversal-first/run-late-failure.ts` → `stripe_test_mode_late_failure_results.txt`
  (7 passed). Stripe fails the test refund ~2 minutes after accepting it, and then refuses any further
  refund to that card, so a late-failed card refund ends with staff refunding another way.
- Still needs approval: connecting it (notification / sweep), reopening the real order and tax ledger entry,
  and the business rule for paying a buyer whose card cannot be refunded.

## Repaying a buyer another way (Dec 5 2026) — `stage2d_manual_repayment.sql`, NOT applied
Apply order is now `migration.sql` → `stage2_reserve_holds.sql` → `stage2c_late_refund_failure.sql` →
`stage2d_manual_repayment.sql`. Rollback in reverse; the 2d rollback refuses while any repayment is on record.
- App (held, unwired): `src/lib/refundManualRepayment.ts`, `refundManualRepayment.server.ts`; the re-send in
  `refundRecovery.server.ts` now claims the case on the record before any money moves and never sends once a
  repayment exists.
- Checks: `scripts/refund-reversal-first/run-stage2d.sh` (45 PASS), `src/lib/refundManualRepayment.test.ts` (8).
- Staff procedure: `docs/refund-manual-repayment-procedure.md`.
