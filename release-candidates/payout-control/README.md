# Payout control, withdrawal monitoring and the "never sent" correction (Dec 12 2026)

Status: built and tested in the Critical Launch Readiness draft only (migrations 0204 + 0205; schema.sql is their
combined final form, fix-1.sql is the correction 0205 carries). NOT applied to the app, not published, no live
setting changed, no real money moved. Applying anything below needs the Owner's separate approval.

## 1. Read-only audit of the real payment account (…cKUh), Dec 12 2026 11:36–11:52 UTC, GET requests only

| | Account …rlav | Account …7npx |
|---|---|---|
| Kind | Express, US | Express, US |
| Seller dashboard | Provider's Express Dashboard | Express Dashboard |
| Who bears losses / negative balances | PullBid Live (platform) | PullBid Live |
| Onboarding | complete, charges and bank payouts enabled | not finished (13 items due), nothing enabled |
| Payout schedule now | automatic, daily, 2-day delay | automatic, daily, 2-day delay |
| Bank destination | 1 US bank account; standard and instant methods available | none |
| Provider balance | $0.00 available, $0.00 pending, $0.00 instant | $0.00 |
| Bank payouts so far | 1 automatic, $1.80, paid May 29 2026 | none |
| Pending / in-transit payouts | none | none |
| Disputes | none on the platform account | none |

Two connected accounts exist in total; both are labelled with their seller. Platform balance $21.26 available.
Every new account the app creates is Express on the provider's default (automatic daily) schedule.

## 2. Can PullBid Live enforce payouts on request? What the provider documents and what was tested

- For accounts with the Express Dashboard (all of ours) and accounts with no provider dashboard, the platform can set the
  schedule and perform manual payouts. For accounts with the provider's full dashboard it cannot unless platform
  controls are configured. Source: https://docs.stripe.com/connect/manage-connected-account-payouts
  Tested (test mode): an Express account created with the on-request schedule reads back on request; an existing test
  account was switched through the app's own step.
- On request, the provider holds the balance until PullBid Live asks for a payout, but only up to a limit by the
  seller's country: United States 2 years, Thailand 10 days, every other country 90 days. The provider states this is
  not escrow. Source: https://docs.stripe.com/connect/manual-payouts
- **The schedule alone is not exclusive control.** What a seller can do in the Express Dashboard is set by the
  platform's Express feature settings (https://docs.stripe.com/connect/customize-express-dashboard). The payout
  components the provider offers can let an account holder start instant or standard payouts and edit the payout
  schedule when those features are on. These settings cannot be read through the API, so they were NOT verified.
  Owner check before any live change: in the payment dashboard's Connect settings for the Express Dashboard, confirm
  that connected accounts cannot edit the payout schedule and cannot start payouts (instant payouts off).
  Preview the result with a test connected account.
- Because of that, the design does not rely on the schedule alone: every account is re-read continuously, a schedule
  that drifts closes the seller's new sales and raises an alert, and any bank payout PullBid Live did not request is
  recorded as an alert (tested with a genuine test payout made outside the sender).
- The app itself never requests instant payouts (the sender sends `method: standard` only; a test fails the build if
  another payout call appears).

### Conflicts for the Owner's review (not decided here)
1. The release rules keep part of a seller's earnings back (release percentages, the 5% that is never released at
   the top tier). With destination charges the whole seller share sits in the seller's provider balance, so the
   kept-back part would stay there, and the provider requires it to be paid out within the holding limit (2 years in
   the US; 90 days elsewhere). An amount kept back with no end date cannot stay in a seller's provider balance
   indefinitely. Options: (a) define what happens to kept-back amounts before the limit (a legal/policy decision);
   (b) move to the already-documented target model (separate charges and transfers), where only released amounts are
   ever transferred to the seller and unreleased funds stay on the platform balance. (b) changes how sales are
   charged and needs its own approved cutover; existing destination charges must never be transferred again.
2. Sellers outside the US would have a 90-day limit (10 days in Thailand), shorter than the time it can take to reach
   higher release tiers. All current accounts are US.
3. PullBid Live bears negative balances on these accounts (refunds and disputes after a payout). Holding payouts
   until delivery + 4 hours reduces this exposure; it does not remove it.

## 3. What was built (all off for real accounts)
- Records: `seller_payout_control` (one row per account: schedule, owner match, status decided by the database),
  permanent `seller_payout_control_events`, `withdrawal_alert_reviews`.
- `payout_control_observe` / `payout_control_seen_payout` / `seller_payout_controlled` (the gate: a seller passes only
  when every account on record is controlled and was checked within 36 hours).
- App: `src/lib/payoutControl.ts` (rules), `payoutControl.server.ts` (monitor, the single change it can make, the
  gate), `/api/public/hooks/payout-control-monitor` (cron-protected, NOT scheduled), observation on seller-account
  notices, the gate on Marketplace checkout (real sales), live-show charges and every offer authorization/capture,
  and new accounts created on request. All of it does nothing for real accounts until the server setting
  `SELLER_PAYOUT_CONTROL_RELEASED` is exactly "true".
- Owner page `/admin/owner/withdrawals` (Finance → Withdrawal monitoring).
- `withdrawal_record_not_sent`: Owner-only correction; see section 5.

## 4. Live change plan (NOT executed; each step needs the Owner's approval)
Accounts: 2. Current → target: …rlav daily → on request; …7npx daily → on request (it cannot receive payouts yet).
Pending funds: both balances are $0.00 and no payout is in transit, so no seller money is affected by the change.
If a balance exists on the day, the plan step waits for any payout in transit and then leaves the balance to be paid
through withdrawals under the release rules (scripts report this per account; nothing is decided automatically).

Order (dependencies first):
1. Owner confirms the Express Dashboard feature settings (section 2) and decides conflict 1.
2. Apply to the app, in this order: seller approval notice fix (0200), withdrawal concurrency repair (0201),
   withdrawal execution (0202, 0203), payout control (0204, 0205). Decide the stuck $9.50 first (section 5), because
   0201 counts it as in progress.
3. Publish the app code (sender and payout control still off).
4. Schedule `payout-control-monitor` (read-only at the provider) and let it record both accounts; confirm on the
   Owner page that they show "Not controlled — the provider pays this account automatically".
5. Tell the affected seller(s) in advance that bank payouts will be made on request under the published release
   rules instead of automatically (wording for the Owner's approval; legal terms already describe the release rules).
6. Set `SELLER_PAYOUT_CONTROL_RELEASED=true`. From then: new accounts start on request; a seller whose account is
   not controlled cannot take new sales. Run the one-time change for the two accounts (the app's own step; it sends
   exactly `settings.payouts.schedule.interval = manual` and nothing else).
7. Verify: Owner page shows both "Controlled"; provider dashboard shows manual; no automatic payout appears the next
   day; drift test by the Owner is optional.
8. Only then consider `LIVE_WITHDRAWAL_SENDER_RELEASED` and scheduling the sender (separate approval), and only then
   seller sales (`LIVE_SELLER_SALES_RELEASED`, separate approval). Never open seller sales while accounts are on the
   automatic schedule, or the release rules will not apply to real money.

Rollback: unset `SELLER_PAYOUT_CONTROL_RELEASED` (gate and new-account behaviour off at once); to return an account
to automatic payouts the Owner changes its schedule in the provider dashboard (the app has no step that does this,
on purpose). Database: `recovery.sql` (keeps every record); `rollback.sql` is rehearsal-only.
Do not leave accounts on request with the sender off for long once real sales exist: sellers could not be paid.

## 5. The stuck $9.50 withdrawal — recheck and prepared correction (live record NOT modified)
Rechecked Dec 12 2026 11:52 UTC, read only.
Provider, seller account …rlav: bank payouts: one, $1.80, automatic, paid May 29. Transfers to the seller: $35.56
(May 22 05:43, fully reversed; the charge behind it was refunded in full, $35.56, not disputed) and $2.00 (May 22
08:20). No payout and no transfer of $9.50; none naming the withdrawal. Provider balance $0.00 available, pending
and instant. App records: withdrawal …7c58, $9.50, "processing" since May 22 05:56:01 (never changed), no provider
reference, no failure reason; it is the only withdrawal record. The seller has 7 orders, none delivered, none with
released earnings, $0.00 paid out in the records, no earnings history rows.
Conclusion: never sent; no entitlement behind it.
Observation for the Owner: the $1.80 automatic payout came from a $2.00 payment on May 22 that the provider paid out
by itself; this is the automatic-payout conflict in practice, and is separate from the $9.50.

Prepared correction (rehearsed on a record of the same shape, 18 checks): the Owner presses "Record as not sent…"
on the Withdrawal Monitoring page of the published site. The server then re-reads the provider itself (payouts and
transfers on the seller's account since the day before the request), refuses if anything of that amount or naming
the withdrawal exists or if the search is incomplete, and otherwise records, in one step: status "failed" with
"Not sent: <the Owner's reason>", plus a permanent history entry holding the complete original record, the evidence,
who recorded it and "money moved: false". The original row keeps its id, amount and date. No money moves; nothing is
sent to the provider. It needs 0201–0205 applied and the code published; until the Owner approves that, nothing is done.

## 6. Tests actually run (Dec 12 2026, this draft's isolated data)
- `bun scripts/payout-control/run.ts` → 50 passed, 0 failed (rules-output.txt): control status, gate, drift, payouts
  not requested by the app, permanence, access (visitor/member/Owner browser all refused on the steps; only the Owner
  reads), monitor pass, the single provider change, the correction's refusals and its accepted path, alert reviews.
- `bun scripts/payout-control/run.ts --provider --provider-only` → 11 passed (provider-test-output.txt), genuine test
  accounts on …cKUh in test mode: Express account created on request; existing account switched by the app's step;
  schedule changed back at the provider → drift alert and gate closed on the next pass; a test bank payout made
  outside the sender → found and alerted once; the rest of the balance stayed; account restored afterwards.
- Regression: withdrawal execution 67 passed; rule tests (payoutControl.test.ts and related) passed.
- Page: Owner test account on desktop (1280) and phone (390): loads, no sideways scroll, history of the rehearsed
  correction visible, alert review works; an ordinary member is refused and sees no record.
NOT tested: what a seller can do inside the Express Dashboard (needs the Owner's settings check and a hands-on test
seller); that the provider makes no automatic payout over several days on request (documented, not waited for);
provider-delivered notices (a draft cannot be reached); the "Record as not sent" button pressed on screen (its server
code was tested directly); anything on real accounts.

## 7. Status update, Dec 18 2026
Steps 1–4 of section 4 are done (Owner's Express check 13:19 UTC; migrations applied; code published; monitor
scheduled hourly, job 39). Conflict 1 no longer applies: every seller receives 100% after delivery + 4 hours.
Step 6: the setting was stored at 13:38 UTC with the Owner's authorization and takes effect at the next publish;
the hourly check then makes the change for rlav and 7npx. Steps 7–8 remain.
