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
