# Financial launch verification — Dec 18 2026, 13:00–13:10 UTC

Read-only. No Stripe setting, payment, payout, financial record, database object or publication was changed.
Sources read this session: the real Stripe account ending cKUh (notice destinations, seller accounts, recent events,
tax registrations), the live database (read queries), the published site (unsigned requests), the code at 4a630ed5.

## 1. Owner confirmations recorded (Owner, Dec 18 2026, on pullbidlive.com)
- Accepted Seller Agreement 1.1 and Seller & Host Agreement 1.1; own listings returned to sale automatically.
- Personal staff code works and the Owner Portal opens.
- @MeekM sets his personal staff code later; his Admin role and portal tab stay. This does not block launch.
These are the Owner's own checks. Not covered by them: an Admin's unlock, automatic relock, the advanced security scan.

## 2. Real Stripe notice destinations (read 13:03 UTC)
| Destination | Events | Status | Purpose |
|---|---|---|---|
| project--c81c8301…lovable.app/api/public/payments/webhook?env=live | 15 | enabled, real mode | The app: orders, payments, refunds, disputes |
| api.lovable.dev/projects/c81c8301…/payments-webhook/live | 11 | enabled, real mode | Lovable's payments reporting; never reaches app code. Keep, do not edit |

Primary, 15 events (matches the Owner's report): customer.subscription.created / updated / deleted,
checkout.session.completed, invoice.payment_failed (the original five), plus payment_intent.succeeded,
payment_intent.payment_failed, payment_intent.canceled, checkout.session.async_payment_succeeded,
checkout.session.async_payment_failed, checkout.session.expired, charge.refunded, charge.dispute.created,
charge.dispute.updated, charge.dispute.closed. Nothing is missing for payments on PullBid Live's own account.

Checks
- Both addresses belong to this project. Neither is the Team Testing copy (separate project and backend).
- The address is one the app treats as the real site (same list as pullbidlive.com), so real notices are accepted there.
- Signature: an unsigned request to the address on both pullbidlive.com and the project address was refused (400
  "Invalid signature"), 13:08 UTC. The check uses the stored real signing secret (present; value never read).
- Environment separation: a notice whose mode does not match the address is acknowledged and applied to nothing (code + tests).
- Duplicates: each payment notice is recorded once in processed_webhook_events under a payment-based key; a repeat is
  answered "duplicate" and applied to nothing; Marketplace settlement dedupes inside its own database step (code + tests).
- NOT yet shown: a real notice of one of the ten new types arriving and being applied. Stripe's recent real events
  contain no payment since the change (latest event: tax settings, 0 waiting deliveries). The first real payment is the proof.

## 3. Seller-account (Connect) notices
Stripe sends seller-account events (account changes, bank payouts) only to a destination that listens to
"Connected accounts". Neither existing destination does, and the primary one must not be reused for it: a second
destination has its own signing secret and the primary address accepts only one.

Address that already handles them in the published code: https://pullbidlive.com/api/public/stripe/webhook
(refuses unsigned requests: 400, 13:08 UTC). It verifies with the stored setting STRIPE_WEBHOOK_SECRET. That setting
exists, but no destination in Stripe uses this address today, so its current value belongs to a destination that no
longer exists and must be replaced with the new destination's secret (a production setting: Owner approval and the
Owner enters the value in the secure form, never in chat).

Events to select: account.updated, payout.paid, payout.failed, payout.canceled, payout.updated.
(capability.updated may be added; the real path acts on account.updated and ignores it.)
Do NOT add payment, charge or checkout events to this destination.

Is it required? Not to take payments. It is needed for instant reaction: without it a seller account change or an
unrequested payout is noticed at the next scheduled check instead of at once, and a bank payout is confirmed by the
sender's next pass instead of by Stripe's notice. Recommended together with the payout control release.
Not proven: this address has never received a real seller-account notice. The same steps were applied from a genuine
TEST notice on Dec 17.

## 4. Automatic payout control — review against the Owner's nine requirements (Dec 18 13:05 UTC)
Finding: the system already exists (payoutControl*.ts, withdrawalSender*.ts, migrations 0201/0202, Owner Withdrawals
screen). It is switched off behind two Owner settings and its two scheduled checks have not been created. No duplicate
system was built. 45 automated tests of these rules re-run today: 45 passed.

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 1 | New seller accounts start on Manual | Built, off | Account creation sends the on-request schedule once SELLER_PAYOUT_CONTROL_RELEASED is "true" |
| 2 | Verified before sales | Built, off | Every sale path asks the database whether the seller's account is confirmed on-request and was checked within 36 hours; otherwise "This seller cannot take new sales right now. No charge was made." |
| 3 | Existing accounts checked | Built, not scheduled | Monitor reads every seller account; once released it sets confirmed automatic accounts to on-request and waits while a bank payout is on its way |
| 4 | No bypass through Express | Partly enforceable | See limits below |
| 5 | Periodic monitoring and Owner alert | Built, not scheduled | Records drift and any bank payout PullBid Live did not request (automatic or instant) as alerts; no schedule exists yet |
| 6 | 100% of eligible earnings, 24/7 | Rule live; sending off | 100% rule live since Dec 18 (0261/0262). Requests are accepted on the published site; nothing sends them until LIVE_WITHDRAWAL_SENDER_RELEASED and the sender schedule exist |
| 7 | No routine Owner approval | Built | The sender pays every due request by itself; the Owner acts only on alerts |
| 8 | Audit and no duplicate payouts | Built | One in-progress withdrawal per seller, a repeat request returns the same withdrawal, one fixed retry key per payout at Stripe, an uncertain attempt looks for the existing payout first, permanent event history |
| 9 | Owner Finance visibility | Built | Owner Portal → Withdrawals shows both switches, alerts and payout control history. Empty until the monitor's first run (0 account records today). Not opened this session |

Stripe read today: accounts ending 0mnJ Manual (enabled), rlav **Daily automatic** (enabled), 7npx Daily (unfinished).
All three are Express, which Stripe documents as accounts whose payout schedule the platform sets and for which the
platform performs manual payouts (docs.stripe.com/connect/manage-connected-account-payouts).

Limits found
- Express dashboard features (whether a seller may edit the payout schedule or start an instant payout) are a setting
  of the Owner's Stripe dashboard (Settings → Connect → Express dashboard → Features). The API does not show it, so it
  is NOT verified. Safe alternative already built: the monitor flags every payout PullBid Live did not request, puts a
  drifted schedule back, and the sale gate stops new sales for an account that is not confirmed.
- The app's withdrawals use standard bank payouts only; it never requests an instant payout.
- Whether the real key may change a seller's schedule was not tested (no change is allowed without approval). The
  same call worked in test mode.
- "24/7" is when a seller can ask. Money reaches the bank on Stripe's normal timing, and a request waits while Stripe
  is still settling the card payment behind it.
- Once the gate is enforced, a seller whose account was not checked for 36 hours cannot take new sales. The monitor
  must therefore run reliably; hourly is proposed.
- Requests are sent only when the scheduled sender runs; a 5-minute schedule is proposed (288 short runs a day).
- No real withdrawal has ever been sent by this system. The first one must be followed to the bank.

Proposed activation order (each step needs the Owner's separate approval; none was done)
1. Owner: Stripe → Settings → Connect → Express dashboard → Features: report what it shows; switch off schedule editing and instant payouts if offered.
2. Create the hourly monitor schedule. It only reads. Confirm three accounts appear in Owner Portal → Withdrawals.
3. Set SELLER_PAYOUT_CONTROL_RELEASED to "true": rlav (balance $0.00) and 7npx move to on-request at the next run, new accounts start on-request, the sale gate applies.
4. Create the Connect destination of section 3.
5. Create the 5-minute sender schedule and set LIVE_WITHDRAWAL_SENDER_RELEASED to "true". Follow the first real withdrawal to the bank.
Undo: remove the two settings and schedules; nothing is deleted. A schedule can be set back to daily in Stripe.

## 5. The $9.50 withdrawal of May 22 2026 — for approval
Record …7c58, $9.50, status "processing", no Stripe reference (read 13:10 UTC; the only withdrawal on record).
Stripe (read Dec 18 03:16 UTC, earlier reads Dec 12): no payout and no transfer of $9.50; transfers $2.00 and $35.56
(fully reversed); one automatic payout of $1.80 on May 29; seller balance $0.00. The sale behind it was refunded.
Proposed correction: Owner Portal → Withdrawals → the $9.50 record → Details and history → "Record as not sent…".
The step reads Stripe again first, changes only this record's status with the reason, and writes a permanent history
line. No money moves. Not done.

## 6. New York sales tax
Stripe: New York state sales tax registration active since Dec 18 2026 00:01 UTC. Default product category: general tangible goods.
Tax Center: New York still "Unknown" (read 13:10 UTC), so every purchase shipped to New York is stopped before payment.
Remaining: (1) Owner Portal → Tax Center → State register → New York → status Registered, registration date
2026-12-18 (the date Stripe shows; use the date on the permit if it differs), save. (2) One checkout shipped to a New York
address showing Stripe's calculated tax. (3) Accountant: which other states need registration. The Owner's permit
itself was not seen here.

## 7. Nine performance notices (not security) — for later
Tables seller_payout_restrictions, seller_risk_exclusions, seller_payout_relief_reviews (0 rows each, read 13:08 UTC).
Six read rules evaluate the signed-in member once per row instead of once per query; each table has two read rules
for the same role (three notices). No effect at launch: the tables hold only documented payout reductions and stay
small. Later correction: wrap the member lookup so it runs once per query and merge each pair into one rule; access
stays identical. Needs a rehearsed database change and approval. Not scheduled.

## 8. Launch readiness (unchanged)
- Business systems: **11 of 18 (61.1%)**. Technical checks: **67 of 79 (84.8%)** (67 passed, 5 partial, 4 blocked, 2 not tested, 1 failed).
- The figures 70/79, 71/79 and 12/18 given in chat earlier on Dec 18 were not supported by the tracker and are withdrawn.
- Why nothing moved: the notice events and the Owner's checks are real progress inside systems 11, 13 and 15, but each
  still has an open part (on-request payouts and a confirmed bank payout; New York recorded and one taxed checkout;
  Admin unlock, relock and the advanced scan).

## Addendum — Owner Express verification and hourly monitoring, Dec 18 2026

### Owner-reported production Express Dashboard Features (13:19 UTC)
| Feature | Owner-confirmed setting |
|---|---|
| Manual payouts | OFF |
| Edit payout schedule | OFF |
| Issue refunds | OFF |
| Manage disputes | OFF |
| View payments | OFF |
| Payment method settings | OFF |
| Top up refunds and disputes balance | OFF |
| Smart Disputes | ON |
| View reports | ON |
| Close account | ON |
| Collect eventually due requirements | OFF |
| Separate Instant payouts option | Not visible |

These are the Owner's dashboard observations, not API readback. Turning off a seller-facing Manual payouts control is not the same as setting an account's bank payout schedule to Manual.

### Step 2 — authorized monitor, not automatic correction
- Created and read back managed job 39, `payout-control-monitor`, active, `12 * * * *`, authenticated POST to `/api/public/hooks/payout-control-monitor`, body `{}`. Runs hourly at minute 12 UTC, normally with a short platform offset. First scheduled callback completion is still pending; schedule creation is not delivery proof.
- Executed the existing monitor explicitly with `enforce=false`, Dec 18 13:21 UTC against live Stripe. Result: 3 accounts, 1 controlled, 2 unsafe, 0 drift events, 0 unexpected payouts in the three-day lookback, 0 linked accounts missing, 0 errors, **0 accounts changed to Manual**.
- Live observation rows were read back. `0mnJ`: Manual, payouts enabled, controlled. `rlav`: Daily, payouts enabled, `schedule_not_manual`. `7npx`: Daily, payouts disabled, `schedule_not_manual`. All three available and pending provider balances were $0.00. Account IDs abbreviated deliberately.
- These are baseline unsafe configurations, not newly detected unauthorized drift. The monitor wrote observation/audit records only; it did not change balances, withdrawals or Stripe settings. Owner Finance can read these stored observations; its screen was not exercised this turn.
- Focused existing payout-control rule tests: **15/15 passed**. No full regression re-run. Local activation checks were false; no release setting was changed. The existing callback switches to correction only after the separately controlled payout release setting is enabled; this approval does not authorize that switch.
- Automatic Manual configuration, seller-account destination/signing setup and the withdrawal sender remain unactivated by this work. No real payment or payout, publication, migration or new paid service.

### Instant Payouts — separate capability, not certified disabled
Stripe documents separate `instant_payouts`, `standard_payouts` and `edit_payout_schedule` controls for embedded payouts. Instant Payouts can therefore exist independently of a daily/manual schedule or a Manual payouts feature. A missing Express toggle does not prove account eligibility or seller access is disabled everywhere.
Sources: https://docs.stripe.com/connect/supported-embedded-components/payouts and https://docs.stripe.com/connect/customize-express-dashboard.
Code search found no Account Session/embedded payouts setup or instant payout request in the app; its withdrawal sender explicitly requests `method: "standard"`. This does not verify the seller's actual Express screen. Remaining check: open an eligible connected account's Express dashboard as the seller and inspect available payout actions without submitting one. Keep independent payout access unresolved until that check. Safe release boundary: do not enable seller funds flow before Manual schedules and seller-side access are verified; monitoring detects unexpected payouts but cannot prevent or undo a payout already initiated.

### Smart Disputes — potential workflow and cost conflict, no policy change approved
Stripe's Smart Disputes prepares evidence; with auto-respond enabled it may submit evidence at the deadline unless the dispute was already answered or accepted. The Express feature being ON does not itself establish that auto-respond is enabled. For direct/destination charges Stripe uses Connect dispute settings; for separate charges and transfers it uses the platform Payments dispute settings.
Sources: https://docs.stripe.com/disputes/smart-disputes and https://docs.stripe.com/disputes/smart-disputes/auto-respond.
It does not replace PullBid Live's independent reviewer/three-level appeal policy or let the app overrule an issuer. Potential conflict: evidence could be submitted without the platform's reviewed response; fees can apply on a won Smart Dispute. Do not authorize automated submission or new fees from this feature observation. Remaining: read platform and Connect auto-respond settings and any account override permissions; verify the applicable charge type. If automated submission is enabled, propose switching it off pending separate Owner approval, or approve a reviewed evidence/deadline procedure. Nothing was changed.

### Readiness
Unchanged: business **11/18 (61.1%)**, technical **67/79 (84.8%)**. Express feature verification and the monitor baseline close substeps, not the whole payout requirement: scheduled delivery, independent Instant Payout access, automatic Manual enforcement and a provider-confirmed eligible withdrawal remain open. Existing agreement acceptance, listing restoration and Owner Portal confirmations stand; @MeekM's later code setup is not a launch blocker.

## Addendum 2 — Consolidated financial launch assignment, Dec 18 2026 13:33–13:45 UTC

Owner statement recorded (13:30 UTC): Stripe confirmed that payout schedules for connected accounts are set per account
or automatically through its API; the Owner must never configure a new seller's schedule by hand.
Owner authorization (13:33 UTC): complete on-request payouts for existing eligible and future sellers once the safety
checks pass; documentation updates need no further permission. Not authorized: real payments or payouts, the withdrawal
sender, changes to financial records, dispute settings, tax certification, publishing.

### A. Safety checks before on-request payouts (all passed, read-only)
| Check | Result |
|---|---|
| Express Dashboard: sellers cannot edit the schedule or start payouts | Owner-confirmed OFF (13:19 UTC) |
| Each account confirmed as its seller's | rlav, 7npx, 0mnJ: confirmed (no "owner not confirmed" reason) |
| Balance at Stripe | $0.00 available and pending on all three (13:21 UTC) |
| Unexpected bank payouts, last 3 days | 0 |
| Records and steps present on the real database | control records, gate, note, observe, seen-payout, withdrawal request, "record as not sent" all present |
| The sale gate cannot be called by a browser or read-only role | refused ("permission denied") |
| Payout, withdrawal, payment-notice, scheduled-job and lockdown tests | 224 of 224 passed (14 files), 13:35 UTC |
| Outsiders at the payout monitor, withdrawal sender and seller-notice addresses | refused (401, 401, 400) on pullbidlive.com |
| Basic security scan | no issues |

### B. What was done
- The server setting `SELLER_PAYOUT_CONTROL_RELEASED` was stored as "true" (13:38 UTC). **The published site reads
  settings only at the next publish**, so nothing has changed on real accounts yet. No Stripe account was changed.
- From the Owner's next publish: (1) every new seller account is created on request; (2) the hourly check (minute 12)
  sets rlav and 7npx to on request, waiting if a bank payout is on its way, and records "schedule_set"; (3) a seller
  whose account is not confirmed on request and checked within 36 hours cannot take a new sale; (4) a schedule that
  drifts is put back and recorded. No manual step per seller.
- Undo: delete the setting and publish (gate and new-account behaviour off). The app never sets an account back to
  automatic; that is done in Stripe.
- Withdrawal sender: left off and unscheduled. `LIVE_WITHDRAWAL_SENDER_RELEASED` is not set.

### C. Findings
- The hourly schedule exists (job 39). Its first automatic run (14:12 UTC) was not yet due at the time of writing: NOT verified.
- The run-history table for scheduled jobs does not exist on the real database, so scheduled runs leave no history
  row; the monitor's own evidence is each account's "last checked" time and its event records. Adding the history
  table is a database change needing approval. Not a launch blocker.
- Tax Center: all 56 state rows are still "Unknown", New York included. Under the Owner's tax rule an Unknown state
  stops the payment, so no shipped purchase can be paid for any state until the Owner records each state's position.
- $9.50 record …7c58: still "processing", $9.50, unchanged. The correction step exists on the real database and
  is pressed by the Owner; nothing was recorded.

### D. Readiness (unchanged)
11 of 18 systems (61.1%), 67 of 79 checks (84.8%). On-request payouts move the failed check "Seller earnings rules
control what reaches a seller's bank" only after the publish and a read-back showing rlav and 7npx on request.


## Addendum 3 — after the Owner's publish (Dec 18 2026, 14:00–14:10 UTC)

### A. Owner actions confirmed
Seller-account destination created (Connected accounts, Snapshot, API version 2025-02-24.acacia, five events:
account.updated, payout.paid, payout.failed, payout.canceled, payout.updated), its signing secret stored as
`STRIPE_WEBHOOK_SECRET`, site published.

### B. Evidence read on the published site
| Check | Result | Evidence |
|---|---|---|
| Unsigned / wrongly signed seller notice | Refused | 400 at 13:59:53 and 13:59:59 UTC ("Invalid webhook") |
| Real signed seller notice with the new secret | **Accepted** | Stripe's account.updated for 7npx answered 200 at 14:01:05 UTC; recorded once in processed_webhook_events at 14:01:07; account row source "notice" |
| Payout control in force | **Yes** | The payout check answered monitor "on", mode "live", setToOnRequest 1 at 14:01 UTC |
| 0mnJ | On request, controlled | Unchanged |
| 7npx | **Daily -> on request, controlled** | Events 4 "schedule_set" (daily -> manual) and 5 "restored", 14:01:05 UTC; balance $0.00 |
| rlav | **Still daily** | Skipped as "bank payout on its way" in error (see C) |
| Hourly schedule | Job 39 active, minute 12 | The 14:01 run was started by this verification with the scheduler credential; the first unattended run (14:12) NOT yet seen |
| New seller accounts | Created on request while payout control is in force | Code path and tests; no new real seller account has been created since the publish, so NOT seen on a real account |

The 14:01 run was a verification call to the same address the schedule calls; it made the one change the Owner
authorized (7npx to on request). No payout, payment or financial record was touched. Withdrawal sender still off.

### C. Fault found and corrected in code (waits on the next publish)
The check "is a bank payout on its way" asked Stripe for payouts with status "in_transit". Stripe does not accept
that value as a filter and answered with every payout, so rlav's old paid payout (…Y8se, $1.80, already arrived)
was read as still on its way and the account was left on daily. Read directly: rlav has 1 payout in total, 0 pending
or in transit. The check now reads each payout's own status. Test added; payout control tests 16 of 16.
**Until the Owner publishes again, rlav stays on daily automatic payouts** (balance $0.00 at 14:01 UTC). After that
publish the hourly check sets it to on request without any manual step. Both paths (hourly check and account
notices) used the same faulty check, so both are corrected together.

### D. Readiness (unchanged)
11 of 18 systems (61.1%), 67 of 79 checks (84.8%). The failed check "Seller earnings rules control what reaches a
seller's bank" needs all three accounts read back on request; rlav is not. Still open: next publish and rlav read
back; first unattended hourly run; withdrawal sender (approval); $9.50 (Owner button); Tax Center states (Owner);
Smart Disputes automatic responses (Owner to check); a real payment notice of the nine new types (none has arrived).

## Addendum 4 — third seller enabled, all accounts on request, easier onboarding (Dec 18 2026, 16:07–16:20 UTC)

### A. Owner report
- Janesly (@TheOnePieceShop, account ending 7npx) completed Stripe onboarding; all three connected accounts show Enabled in Stripe.

### B. Evidence read (nothing changed at Stripe, no payment or payout)
| Check | Result |
| --- | --- |
| Stripe, read directly at 16:1x UTC | 0mnJ, rlav and 7npx: charges enabled, payouts enabled, details submitted, card payments and transfers active, nothing currently due, past due or eventually due, no disabled reason, payout schedule **manual** on all three |
| Notice delivery for Janesly | Seven genuine signed `account.updated` notices for 7npx accepted between 15:54:03 and 16:02:19 UTC, each recorded once in `processed_webhook_events` |
| Automatic synchronization | Her stored seller record was updated at 16:02:19 UTC to charges, payouts and details all true without anyone pressing anything |
| Seller Hub eligibility | Stored record meets the same readiness rule the Seller Hub uses (`sellerConnectReady`). Not opened on screen as Janesly |
| rlav | Switched daily → manual automatically by the **unattended** hourly check at 15:12:06 UTC after the Owner's publish (`schedule_set`, then `restored`) |
| Hourly check, unattended | Ran at 15:12 and 16:12 UTC: three accounts, all controlled, balances $0.00, no drift, no unexpected payout, no error |

### C. Fault found and corrected in code (waits on the next publish)
- The stored record for 0mnJ (@timmy013120) still reads "not ready" (last updated Dec 16) although Stripe has enabled it: Stripe sent no notice for that account after the seller-account destination was created. The Seller Hub corrects this when that seller opens it; nothing else did.
- Correction: the hourly check now also brings a seller's stored readiness up to date when it differs from Stripe (records only; nothing is sent to Stripe). 17 of 17 payout control tests pass, one new.

### D. Easier onboarding for individual and casual sellers (built, not published)
- New sellers choose "As myself (most sellers)" or "As a registered business" before Stripe opens. As an individual, PullBid Live fills in what it already holds: name (only when first and last were given), email, a **confirmed** phone number, a complete US mailing address, and the seller's PullBid Live store page as the website, plus a short description of what is sold. Seen today: Janesly had to type a made-up website ("productdescription.com") because she has none.
- Never sent: date of birth, tax number, identity document, bank account, acceptance of Stripe's terms, industry code. Stripe still collects and verifies these itself.
- Only an account that does not exist yet is prefilled; existing accounts are never changed. One retry key per seller whatever they chose, so two requests cannot create two accounts. The Sales & Wallet button, which does not ask how the seller sells, fills nothing in (independent review, 2 medium findings fixed). If Stripe refuses any prefilled detail the account is created without it, as before.
- Resuming: unchanged and confirmed by reading the code. One stored account per seller is reused; "Continue verification" opens a fresh Stripe link for the same account; a repeated click within Stripe's retry window returns the same account.
- Seven languages. 4 new tests. Not checked on screen as a new seller, and no new real seller has signed up since, so the prefill has not yet been seen inside Stripe's form (whether Stripe lets an individual switch to a company inside its form is not verified, which is why the choice is offered first).

### E. Readiness
- Check "Seller earnings rules control what reaches a seller's bank": **failed → partial**. System 11 "Seller payouts and reserves": **failed → partial**.
- Totals unchanged: **11 of 18 systems (61.1%)**, **67 of 79 checks (84.8%)**. It becomes a pass only after one delivered sale is followed to a confirmed bank payout.

## Addendum 5 — nationwide tax configuration tools and the $9.50 closure (Dec 18 2026, 17:10–17:25 UTC)

### A. $9.50 withdrawal (Owner action, 17:00 UTC) — verified, read only
| Check | Result |
| --- | --- |
| Withdrawal 67caf393 | Closed as not sent ("No provider transfer occurred; original order was fully refunded"), no provider transfer reference |
| Closure record | One "recorded not sent" entry, money moved: false |
| Payout ledger entries | None |
| Withdrawable balance created | None: the account has no delivered or in-progress paid order, so nothing is available or in progress |
| Store-credit wallet | Unchanged since Jun 3 2026 |

### B. Stripe Tax, read from Stripe at 17:12 UTC (nothing changed)
| Account | Tax settings | Registrations | Default category |
| --- | --- | --- | --- |
| Real | Active, head office New York | New York, state sales tax, active (reference ending tpA9GQ) | General physical goods |
| Test | Active, head office New York | New York, active | none (checkout sends the physical-goods code itself) |

### C. Test-mode calculations (no charge, no order): $100.00 item + $5.00 shipping
| Delivery address | Tax | Jurisdictions |
| --- | --- | --- |
| Manhattan, NY 10118 | $9.32 (shipping taxed $0.44) | State $4.00, City $4.50, Metropolitan Commuter Transportation District $0.38 |
| Buffalo, NY 14202 | $9.19 (shipping taxed $0.44) | State $4.00, Erie County $4.75 |
| San Francisco, CA | $0.00 | "Not collecting" (no registration) — the register decides; today it stops the payment |
| Austin, TX | $0.00 | "Not collecting" — same |
| Portland, OR | $0.00 | "Not subject to tax" — still stops until the Owner records Oregon |
Existing tax tests re-run: 77 of 77 (10 new).

### D. Built (not published)
- Tax Center, State tax register: Stripe's registrations for the real account are listed and compared with the register; one button records every state Stripe is actively collecting in as Registered (date Stripe began collecting, Stripe's reference). Scheduled or expired registrations are never recorded. A state recorded as Registered that Stripe is not collecting in is flagged.
- "Not reviewed" view, select all, and one "Change selected" step for status with a written reason, sales threshold, payment-count threshold and warning level. Each state is saved through the existing Owner-only database rule with its own permanent history line. Registrations cannot be recorded in bulk.
- Nightly check (inside the existing nightly reconciliation, no new scheduled job): the Owner is notified when a state's 12-month paid sales reach the warning level and again at 100% of the threshold recorded for it, once per state and level every 30 days.
- No database change. No tax status, threshold or registration was recorded or assumed for the Owner. All 56 lines are still Not reviewed.

### E. Not covered
- The Stripe match and the nightly notice were not exercised on the published site (the real account is read there only); checked in the preview: the register, selection and change window open without errors.
- Threshold figures are the Owner's and the adviser's; none are preloaded. Threshold progress counts Marketplace, Live and PB Store orders; PB Bazaar has no real orders yet and Local Pickup is taxed at the pickup place.
- A real New York checkout has not been run.

## Addendum 6 — controlled live testing and tax thresholds (Dec 18 2026, 17:53–18:10 UTC, Owner-approved)

### A. Tax register (live, read back 18:00 UTC)
- registered: NY (1). no_sales_tax: DE, MT, NH, OR (4). Not reviewed and blocked: 51, of which 47 now carry their own threshold and 4 territories (GU, VI, AS, MP) carry none.
- Thresholds, from the Sales Tax Institute economic nexus guide read the same day: $250,000 AL, MS; $500,000 CA, TX; $100,000 or 200 sales AR, DC, GA, HI, MD, MI, MN, NE, NV, NJ, OH, PR, RI, VT, VA, WV; $100,000 and 200 sales CT; $100,000 AK (local, through the Alaska commission), AZ, CO, FL, ID, IL, IN, IA, KS, KY, LA, ME, MA, MO, NM, NC, ND, OK, PA, SC, SD, TN, UT, WA, WI, WY.
- 51 permanent history lines written; each reason says it was recorded by the assistant on the Owner's approval.
- Not done: no jurisdiction was marked "no obligation". That needs the Owner's confirmation of where the company has an office, staff or stock. Marketplace-facilitator rules were not separately verified.

### B. Controlled payments and withdrawals
- Public sales: no LIVE_SELLER_SALES_RELEASED setting exists (secret list read), so real payments stay closed to the public.
- Production testing switch: off; 0 test payments recorded; limits $25 / $50 / $100 / $300; four testers, all Owner or Admin.
- Withdrawal sender: setting stored as "testers"; code change limits sending to the test list while the switch is on, checked before any read or provider call. Tests: 33 passed (withdrawal rules, job monitor, test-account rules). Effective at the next publish.
- Job 40 "withdrawal-sender-controlled", every 15 minutes (96 runs a day). Until the publish the sender answers "off" and only reconciles records.
- Nothing charged, nothing paid out, no Stripe setting changed.

### C. Not checked
A real purchase, label, delivery, the four-hour release, a real withdrawal and the two-device live show: these are the Owner's steps.

## Addendum 7 — Owner presence confirmation and 47 no-current-obligation decisions (Dec 18 2026, 18:44–18:47 UTC)

- Owner answer, 18:44 UTC: PullBid Live has an office, staff/team members and stored stock in New York only.
- Before changing the register, the same 12-month paid-order read used by the Owner's threshold monitor showed zero counted sales and zero transactions in each of the 47 applicable jurisdictions. Zero sales was not used by itself: the Owner's presence answer and each jurisdiction's own recorded threshold are also in the reason.
- Applied live at 18:46 UTC: 47 jurisdictions changed from Not reviewed to No current obligation. Each retains its individual sales threshold, any transaction threshold and the 80% warning level. No blanket threshold was applied.
- Readback: 47 no_obligation (all 47 with a sales threshold; 17 also with a transaction threshold), 4 no_sales_tax, 1 registered (NY), 4 unknown (GU, VI, AS, MP). Exactly 47 new permanent history lines, one per changed jurisdiction, all at 18:46:11 UTC.
- Sample readback preserved the specific figures: AL $250,000; CA $500,000; CT $100,000 and 200 transactions (both); PR $100,000 or 200 transactions. GU, VI, AS and MP still have no threshold and remain blocked.
- Existing checkout rule unchanged: registered collects only when the provider collects; no-obligation/no-sales-tax allows only a provider-confirmed zero-tax answer; unknown, required, provider disagreement and calculation failure block. The live read-only database credential cannot execute that service-only decision function, so this turn does not claim a new live checkout call; the existing tax/readiness suite passed 78 of 78.
- No charge, payout, registration, tax filing/remittance, Stripe setting or public-sales release was made. Readiness stays 11 of 18 systems and 68 of 79 checks pending the real New York purchase.
