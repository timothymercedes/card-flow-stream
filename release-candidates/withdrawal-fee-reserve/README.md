# Withdrawal fee policy + Seller Payout & Connect Fee Reserve — APPLIED LIVE Dec 31 2026 (migration 0309), every switch off

Owner approved the build on Dec 31 2026 10:12 UTC and installing/finishing it at 10:33 UTC. schema.sql was applied byte for byte as drizzle migration 0309 (124-check rehearsal). No fee is charged: no policy is approved and every switch is off. Switch off only with recovery.sql (keeps every record).

Posted with Owner approval (accounting only): reserve lines 1-2 = Stripe's May 2026 Connect charges (txn_1TdOgmEFKvOVcKUhGspkncis $2.00 account month, txn_1TdON0EFKvOVcKUhME4AIIN6 $0.25 payout fee).

Connected in the app: the payout sender reports paid/failed/cancelled to `withdrawal_fee_settle` (a no-op without an attached fee); new withdrawal requests are refused if a fee switch is on in the app settings or in `withdrawal_fee_settings` until collection is connected.

Workflow (Dec 31 2026, 11:15 UTC): `src/lib/withdrawalFeeWorkflow.ts` is the whole fee transaction (accept with agreement
version, net amount to send, collect after paid with one retry key, actual provider cost, void/return/partial return,
time limit to the Owner, seller receipt, Owner line). Its provider is an injected `FeeCollector`; only a test double
exists (`src/test/withdrawalFeeWorkflow.test.ts`). The sender holds any withdrawal with a fee attached and never marks
a fee collected by itself. Still missing for activation: a real collector for the method Stripe confirms, and a database
step so `withdrawal_begin` / `withdrawal_apply_provider_state` (0202) accept the NET amount for a request with a fee.

- `net-amount/` — NOT APPLIED (Dec 31 2026, 11:50 UTC): provider-neutral database step for the deposit amount
  (`withdrawal_send_amount`, `withdrawal_apply_provider_state_net`); adds two service-only functions, replaces none.
  `bash net-amount/run.sh` = 17 checks with stand-ins for the live payout steps. Apply only after the Owner approves the
  fee and Stripe confirms a collection method; re-prove against the real payout steps first.
- `schema.sql` — five new tables and their own functions. Additive: replaces no existing function, adds no rule to an
  existing table, changes no existing row or balance. Every switch starts off; the surplus transfer cannot be turned on.
- `recovery.sql` — production switch-off that keeps every record.
- `run.sh` — rehearsal on a throwaway local Postgres built from the structure-only copy (123 checks, including five
  eight-way races). Run: `bash release-candidates/withdrawal-fee-reserve/run.sh`.

Rules the package enforces
- Fee basis is the GROSS amount requested; deposit = gross - fee; whole cents, half a cent rounds up; no PullBid minimum.
- One fee per withdrawal request. It is counted only when the provider confirms the payout as paid and is returned exactly
  once (in proportion for a partial reversal) if the payout fails, is cancelled, is never sent or comes back.
- A request made before a policy's effective date never pays a fee. Approval requires a future effective date, a Seller
  Agreement version and a confirmed collection method. An approved version can never be edited.
- Stripe's charges are recorded by Stripe's own transaction id, once, whether or not a payout succeeded. This package holds
  no Stripe rate; expected charges are entered with the amount Stripe has confirmed.
- Reserve lines are permanent. Nothing can be withdrawn from the reserve, by screen, server or database step.

Not in this package (activation requirements)
1. Stripe's written answers on PullBid Live's actual payout and account pricing, stacking, and gross vs net billing.
2. A Stripe-supported way to take the fee from the seller. Candidates Stripe documents: Account Debits (extra cost,
   needs the seller's legally binding consent) for standard withdrawals; the Platform pricing tool for Instant Payouts.
   Neither is chosen or wired. Until one is, `payouts.functions.ts` refuses a withdrawal if a fee switch is on.
3. The sender must send the net amount and call `withdrawal_fee_attach` / `withdrawal_fee_settle`; the Stripe payout
   notices must call `withdrawal_fee_settle`. Not wired, on purpose.
4. The approved Seller Agreement amendment and notice (draft in docs/policy-register/withdrawal-fee-amendment-DRAFT.md).
5. Marking the policy approved in `src/lib/withdrawalFee.ts` (the code refuses a draft whatever the settings say).
6. Owner approval to apply `schema.sql` to the shared database, to post historical Stripe charges, and (separately, later)
   a reserve target and surplus policy.
