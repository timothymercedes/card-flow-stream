# Consolidated Founder Program — draft implementation and approval gates

Updated December 12, 2026. This replaces the obsolete seller-first / twelve-month campaign plan. The Owner approved draft development only. The program is OFF. No publication, acceptance, real charges, provider payouts, external purchases or production migration has been performed.

## Approved rules

- First 1,000 unique verified people after opening: immutable numbers, no recycled slots. Diamond 1–100 = 10%, Gold 101–500 = 7.5%, Silver 501–1000 = 5% of actual eligible commission, not merchandise value. Email and phone confirmed; good standing; full identity/tax/payout verification before cash. Lifetime recognition; misconduct decisions separate from financial eligibility.
- Durable first-valid, single-level attribution. No self/related/fraudulent referrals or reassignment after deletion. Two different founders: half of each tier allocation. Same founder: one full allocation. One valid side: full allocation. An inactive side is not reassigned to the other. Fraud is excluded altogether, not turned into company savings.
- Marketplace/live/eligible pickup merchandise only; PB Hub/Bazaar/Trade, tax/shipping/tips/processing excluded. Combined founder earnings plus company savings never exceed 10% final eligible commission. Integer cents rounded down. No added buyer/seller fee.
- Payment-time attribution, agreement and eligibility snapshot; provisional reserve, final commission reconciliation after intro/VIP/refunds; release 30 days after later delivery/reconciliation, held for disputes. Refund/chargeback reversals remain possible after release/payout and create recovery balances.
- Monthly earned cap $500 per founder, Eastern calendar month, no rollover. $25 withdrawal minimum; last legitimate terminated-participant payout can waive it. No fixed $2,500 aggregate budget.
- Proposed monthly qualification: five new verified referrals including two purchasers OR two newly verified sellers with a qualifying completed sale OR $2,500 referred sales, plus a new converting referral within 90 days. These thresholds remain draft defaults for final review.
- First failed month: next month is grace and earns. Second consecutive failed month: future earnings suspended at next ET month boundary. Third: final warning with termination notice. Fourth: termination only after the fourth month closes AND at least 30 days notice. Qualifying while suspended restarts prospectively; post-termination reinstatement Owner-only. No retroactive forfeiture or paused-transaction reward.
- Buyer/seller inactivity tracked independently by qualifying purchase/sale, not login: 30/60/90-day warnings, permanent 120-day financial expiry; preserve history and earned funds. A new referral with no conversion counts from attribution.
- Company Founder Account receives only otherwise unearned shares due to financial ineligibility, expiry or cap. Previously earned funds never become savings. Separate provisional/reconciled/transferred and lifetime gross/net/reversed amounts, exact source founder/order/side/reason/cutoff; founder liabilities, seller reserves, tax and credits excluded.
- Agreements versioned, explicit decisions and evidence; prospective changes require 30 days notice. Security/fraud suspension can be immediate with review/dispute. Legal retention schedule is not yet approved; no perpetual personal-data promise.
- Spins 3/2/1 are recorded only. Complimentary redemption, wheel repair, prizes and regulatory approval separate. Seller +7 days at 3% within existing $3,000 cap and buyer $2 spend-only incentive after first $25+ purchase are OFF, unimplemented proposals; intro promotion and Elite VIP unchanged.

## Actual implementation

| Area | Status | Evidence / limitation |
| --- | --- | --- |
| Ranking, duplicate protection, immutable attribution | PASS isolated | Rehearsal includes 1,100 concurrent joins, tier boundaries, full capacity and duplicate/referral guards. |
| Allocation/rounding/cap/refund/retry rules | PASS isolated | SQL scenarios cover mixed tiers, same/dual founders, ineligibility, cap crossing, refunds, ledger recovery and races. Not real provider settlement. |
| ET monthly statuses and 120-day expiry | PASS isolated candidate | Scenario tests prove the implemented state machine. Qualification semantics below still require review. |
| Founder subaccounts/company savings | PASS isolated | Source allocations, reversals, simulated transfers, deficits, hash chain, intact switch-off records. No actual segregated cash. |
| Owner Management Center | PASS limited browser | Owner overview, locked switches, search for an invented founder and detail; Admin/member denied company account. All action/tax/agreements/investigation workflows not browser-tested. |
| Company account | PASS limited browser | Off/empty position, no-match search, 390px width, CSV/XLSX/PDF and saved report retrieval. Nonzero contribution groups/filtered subtotals not browser-tested. |
| Founder Rewards dashboard | PASS limited browser | Invented suspended founder retains own dashboard/history and payouts remain off. No post-termination company information exposed by this tested path. Full banned/deleted-account alternative process not built. |
| PDF/XLSX/CSV | PASS limited | Actual downloads, PDF identity/confidentiality/manifest/page numbers, real XLSX multi-sheet archive, owner saved retrieval with full canonical hash. Nonempty multi-page evidence exports, phone Safari/native downloads not tested. |
| Real-time updates | NOT COMPLETE | Screens poll every 30/60 seconds; this is not event-driven realtime. Private audience-safe broadcast integration remains to be designed and verified. |
| Full universal transaction search | NOT COMPLETE | Directory search and contribution-history search implemented; not one shared global search across every tab/object/history identifier. Reads bounded to 20,000 contribution rows; filtering/subtotals in server memory, not scalable database pagination. |
| Lifetime frame | NOT COMPLETE | Shared Founder badge and number implemented; frame rendering not integrated. No fabricated claim of usable cosmetics. |
| Agreement email delivery | BLOCKED | In-app notices/decision history exist. No real email sent. Delivery/acceptance evidence and durable dispatch require managed-email integration and controlled testing. |
| Funding/payout/provider integration | BLOCKED | No provider contract verified for non-seller participants. Member cash request endpoint refuses; Owner transfer endpoint simulation-only. No fake bank deposit. |
| Secure member downloadable statement | NOT COMPLETE | Member statement on-screen; downloadable secure member PDF/XLSX process not yet implemented. |
| Localization/full responsive/native acceptance | NOT TESTED | New Founder copy is English. 390px Founder member view verified in light appearance and Owner screens in dark; Owner shell remained dark during a light-mode attempt, so Owner light appearance is not verified. All tabs/native/accessibility paths not fully exercised. |

## Recorded draft migrations and safety

0204_founder_program.sql and 0205_founder_program_record_guards.sql are recorded in the Drizzle journal and applied to this draft's isolated database. 0205 repairs a shared-table guard discovered by rehearsal; fixes per-table immutability. Neither was applied to the published app. Accepting this draft would carry both recorded structure changes into the app automatically; the draft's own data would not move. Do not accept without separate Owner review.

Founder base tables have RLS, no anon/authenticated access; server methods authenticate and derive member identity, or recheck Owner role plus personal staff code. Withdrawals and company transfers are never exposed as real provider actions. Server release flag FOUNDER_PROGRAM_RELEASED is not enabled; app joining/attribution/cron work require it, cash remains unavailable regardless. All database program switches confirmed false after tests.

Rehearsal uses a disposable Postgres built from structure-only snapshots, applies exact migration bytes, and preserves existing order triggers/functions (except intentional shared badge extension). recovery.sql disables settings/event hooks without deleting records; recovery-undo.sql restores hooks but leaves settings off. A full destructive rollback is intentionally not supplied.

Example data: db/seed.sql contains two invented example founders and a reinstatement case, plus throwaway example.com logins. It uses plain INSERT statements, applies in one transaction, and never opens the program or copies real customer records. Example credentials: founder-james@example.com / founder-maria@example.com, password DraftFounder!2026. Future drafts replay these examples; they never move into the app on acceptance.

## State-machine and economic decisions requiring final review

1. Initial partial month is exempt in the implementation; first full ET month is the first evaluated month. Late delivery/refund must not claw back past qualification, but current monthly-result immutability needs a documented adjustment policy and full retrospective reconciliation tests.
2. Qualification currently uses recorded referrals/first completed sale and referred volume. Explicit **new seller verification-time** evidence must be integrated; do not launch by assuming sale creation proves seller verification. The new-converting-referral definition and ET-boundary 30-calendar-day notice behavior need final approval (current hold/notice calculations use elapsed days).
3. Prospective settings are history-recorded, but thresholds/caps are not yet version-snapshotted into every future month/payment. Do not change financial settings after launch until effective-dated policy snapshots are implemented.
4. VIP reviews are weekly, not necessarily order-linked; proportional conservative allocation is candidate logic, not proof of final production commission. Reconcile provider charge/refund/commission ordering against real sandbox notifications before activation.
5. Payment-time snapshot currently can be first recorded by an asynchronous event; missed events and daily backfill must be tested against historical effective-dated status/attribution changes. Do not assume replay reconstructs the original moment perfectly.
6. Existing shared settlement paths remain separate (domestic atomic Marketplace versus Live/international writers). Founder additions do not fix or unify them; real provider end-to-end verification is still required.

## Provider funding and segregated cash plan for separate approval

No new bank account exists. Ledger balances are obligations/proposals, not deposits. Proposed funding lifecycle:

```text
Signed provider settlement + reconciled final eligible commission
  -> source allocation (founder liability OR company-owned savings)
  -> approved segregated cash account / reserve funding confirmation
  -> provider/bank statement reconciliation
  -> founder payout OR Owner operating transfer
  -> signed provider confirmation + immutable source allocation
```

Before money movement: confirm legal/provider support for non-seller recipients and tax collection; choose actual custody/segregation model; map every source to settled cash; reserve founder/disputed liabilities; permit company transfers only from provider-confirmed free cash above emergency floor; require fresh additional authentication/reason/idempotency. Reversals after transfer create explicit deficits, never hidden cross-funding from taxes/customers/sellers. A provider webhook, reconciliation and negative-balance handling must be implemented/tested before any real payout.

Seller incentive economics: extending the existing 3% window can lower commission that would otherwise be earned; it cannot reset the $3,000 cap or stack another promotion. Buyer $2 credit is a separate spend-only liability/budget, must be issued once after completed qualifying merchandise purchase and reversed/held under approved fraud/refund policy. Both require profitability and legal review; no existing promotion altered.

## Proof and remaining activation blockers

- Isolated SQL rehearsal: 256/256 checks, includes original-function/order-trigger preservation and non-destructive switch-off.
- Full application regression: 2,930 passed, nine pre-existing isolated Stripe tests skipped (342 passing test files). Latest build log: build OK.
- Browser proof: /tmp/browser/founder, Owner and member screenshots; report files downloaded/parsed. Temporary evidence paths are session artifacts, not app download links.
- No real Stripe payment, refund, chargeback, founder payout, bank/provider funding, operating transfer or live pickup was performed.
- Legal/tax/referral disclosure/retention/unclaimed balances, profitability, provider/non-seller support, genuine seller-verification qualification, effective-dated policies, complete global search, realtime, frame, member exports and full operational acceptance remain launch blockers. Program is not claimed complete or ready to launch.
