# Withdrawal execution, the stuck withdrawal, the team copy and test setup (Dec 12 2026)

Nothing here was applied to the app, published or merged. No real money moved.

## 1. The stuck "processing" withdrawal — read-only reconciliation
App record: withdrawal …7c58, $9.50, seller …a8f6, recorded May 22 2026 05:56 UTC directly as "processing"
(created and last changed at the same instant), no provider reference, no failure reason.
Provider (real account …cKUh, read only):
- Seller account …rlav (Express, payouts enabled, bank ending 4819, automatic daily schedule).
- Transfers to the seller: $35.56 on May 22 05:43 (fully reversed) and $2.00 on May 22 08:20. None of $9.50.
- Bank payouts: one automatic payout of $1.80 on May 29. None of $9.50, none requested by the app.
- Seller provider balance: $0.00 available, $0.00 pending.
App side: the order behind the $35.56 sale was refunded ($33.98) and cancelled; the seller has no delivered, paid
order and no released earnings; no earnings history rows.
Conclusion: the $9.50 was never sent and is not owed. Proposed resolution (needs the Owner): record it as not sent
(failed) with the reason "never sent; the sale behind it was refunded". This moves no money and frees nothing real.
Not done: no cancel, retry, release or status change.

## 2. Separate team copy — requirements, cost, plan (not created)
Cost (Lovable documentation): no per-project fee. The copy's own backend use draws on the workspace's shared monthly
Cloud grant (20 credits) and then on the credit balance. Building and testing in it costs credits like any other chat.
No paid external service is needed: the payment provider's test mode and the carrier's test mode are free.
Unknown until it runs: its monthly backend usage; expected small with test traffic only.
What a remix copies: code and the structure of the data. Not copied: any member data, secret values, custom domains.
It starts unpublished with its own backend.
Plan (each step waits for approval of the step before):
1. Owner creates the remix (or approves creating it). No custom domain.
2. Store only test settings there: STRIPE_TEST_SECRET_KEY, STRIPE_TEST_PUBLISHABLE_KEY, STRIPE_TEST_WEBHOOK_SECRET,
   a carrier TEST key, TEAM_TEST_ENVIRONMENT=true, a new CRON_SECRET. Never store STRIPE_SECRET_KEY,
   STRIPE_LIVE_API_KEY, PAYMENTS_LIVE_WEBHOOK_SECRET or a live carrier key: the app's own check (teamTestBackend)
   refuses to settle test payments when any real credential is present.
3. Email: leave the sender unconfigured or restricted to the team's own addresses, so no outside person is ever emailed.
4. Example data and test accounts only (the Shipping Reserve example set is ready).
5. Publish the copy so the provider can reach it, add its test notice address, run the paid journeys end to end.

## 3. Secure setup steps (never paste a key into chat)
Test browser key: Stripe dashboard of the account ending cKUh -> switch to Test mode -> Developers -> API keys ->
copy the Publishable key (starts pk_test_51TTpKj…) -> Project Settings -> Secrets -> add STRIPE_TEST_PUBLISHABLE_KEY.
The app refuses any key that is not a test key of that account.
Test notice address (in the team copy, once published): Stripe Test mode -> Developers -> Webhooks -> Add destination ->
URL https://<team copy address>/api/public/stripe/test-webhook -> events from "Your account" AND "Connected accounts":
payment_intent.succeeded, payment_intent.payment_failed, charge.refunded, charge.dispute.created, charge.dispute.updated,
charge.dispute.closed, checkout.session.completed, checkout.session.async_payment_succeeded,
checkout.session.async_payment_failed, account.updated, capability.updated, payout.paid, payout.failed, payout.canceled,
payout.updated -> copy its signing secret into the team copy's STRIPE_TEST_WEBHOOK_SECRET. Do not change the real
notice address. The existing test notice address points at the app's preview and carries 2 seller-account events only.
Test seller mapping: the 12 ready test sellers are Custom accounts labelled with short test labels. In the team copy,
create each test seller through the app's own "set up payouts" screen in test mode (this labels the account with the
app account id), or approve re-labelling the existing ones. For withdrawals they also need payouts on request.
The existing withdrawal request rule looks for the seller's verified REAL account record; in a team copy test sellers
therefore need either that rule to read the test record in test environments or a fixture row (open decision).
Carrier keys: the stored SHIPPO_API_KEY is a TEST key and the app uses it, so no real label can be bought today.
Keep it as the test key in the team copy. When real labels are wanted on the app, the Owner replaces the app's own
SHIPPO_API_KEY with the live key in Project Settings -> Secrets (a shared live setting; not changed here).

## 4. Update Dec 12 2026 (11:55 UTC): team copy status, payout control, monitoring
Team copy: NOT created. There is no tool here that creates a copy of the project; the Owner creates it:
Project settings -> Project actions -> Remix (or the project's "..." menu -> Remix), name it e.g. "PullBid Live - Team Test",
no custom domain. What the documentation says carries over: code and the structure of the data (not the data), names of
stored settings without their values; not copied: member data, custom domains, publish state, scheduled jobs, connections.
The documentation does not state a fee or credit charge for remixing.
Important: a remix copies the app as it is today, not this draft. The withdrawal repairs, sender, payout control, test-only
payment routing and the monitoring page exist only in this draft, so they reach a team copy only if (a) the draft is
accepted into the app first (not approved; it would also apply structure changes 0200-0205 to the app's records), or
(b) the copy's own chat rebuilds them from the files in this draft once they are in the app. Owner decision.
After the copy exists, in the COPY's settings only (never paste a key into chat): STRIPE_TEST_SECRET_KEY,
STRIPE_TEST_PUBLISHABLE_KEY, STRIPE_TEST_WEBHOOK_SECRET, SHIPPO_API_KEY (test key), TEAM_TEST_ENVIRONMENT=true, a new
CRON_SECRET. Do not store STRIPE_SECRET_KEY, STRIPE_LIVE_API_KEY, PAYMENTS_LIVE_WEBHOOK_SECRET or a live carrier key there.
Test notice events (connected accounts and your account) are listed in section 3; they already include payout.paid,
payout.failed, payout.canceled and payout.updated, plus account.updated for payout control.
Payout control and the live change plan: release-candidates/payout-control/README.md.
