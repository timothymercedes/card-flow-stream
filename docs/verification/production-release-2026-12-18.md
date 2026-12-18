# Controlled production database release — Dec 18 2026

Owner approval at 04:31 UTC. Frontend already published by the Owner. No website publication, Stripe change, real payout, charge, label or supplier order in this release.

## Applied and individually verified

| Order | Package | Live migration | Production evidence |
|---|---|---|---|
| 1 | Staff privilege separation | 0259 | Three policies require portal mark + role/code/standing; all restricted sections require code. Roles fingerprint unchanged; public posts/stories/listings read 200, anon portal mark returns no profiles. Signed-in Owner sees only the personal code form until entering the code. |
| 2 | Member activity status | 0260 | Two tables RLS-enabled, browsers refused direct reads; internal steps refused to browsers; public LIVE read 200; personal reads refused to anon. Five relation/show triggers enabled; prior privacy choices fingerprint unchanged. Signed-in browser against live database: touch_presence 204, member_activity 200, member_live_now 200; one activity session/settings row created. |
| 3a | Full payout eligibility | 0261 | payout_tier_pct(0) and (60) both 100; all four stored seller shares 100/0, no freeze or override changed; unchanged payout-breakdown and order-hold function hashes. |
| 3b | Risk-based seller protection | 0262 | Three RLS tables, browsers have no write rights; permanent-record guards enabled; appeal kind added. Four shares still 100, no restriction/exclusion/review record created; orders and payout request unchanged. |
| 4 | Seller Agreement 1.1 / listing pause | 0263 | Three sellers flagged, each notified exactly once; all 319 existing acceptances kept. Three pause triggers enabled. Two sampled affected listings answer true; two unaffected listings answer false. A transaction deliberately rolled back proves new bid, offer and purchase each refused with exact pause message; control bid on unpaused listing passes pause guard. Real public listing 4967bd89 retains $107.48, shows pause notice and no Buy Now/Add to Cart. |

Every migration is byte-identical to its approved candidate. Compatibility checked before each package. Five migration entries implement the four packages, because payout package has two parts.

## Protected records — before 04:33 / after 04:48 UTC

| Record | Before | After |
|---|---|---|
| Auth accounts / profiles | 17 / 17 | 17 / 17 |
| Orders | 9 | 9 |
| Order money/payment/hold fingerprint | 678b6262ec926fe01db13629689b5946 | identical |
| Listings | 32 | 32 |
| Listing prices/quantities/closure fingerprint | bca13191c23e9940fe37df1cdc70a97b | identical |
| Vault cards | 51 | 51 |
| Offers / bids | 12 / 0 | 12 / 0 |
| Legal acceptance records | 319 | 319 |
| Roles fingerprint | 48533393daae5151e319f16653cd6e24 | identical |
| Payout requests | 1 | 1 |
| Full payout-request fingerprint | 7812543f882b44d25cb4a14baee78f77 | identical |
| Payout executions / platform payouts / payout adjustments | 0 / 0 / 0 | 0 / 0 / 0 |
| Existing messaging presence-choice fingerprint | 45f27c0a6e1535471c118df26476e368 | identical |

Expected changes: four seller-trust shares 10/90 -> 100/0; three agreement-review flags false -> true; three notices; activity records from signed-in checks. Other notifications from ordinary sign-in/activity are not attributed to the migrations.

## Focused checks and limits

- Basic security scan after release: no issues found. Not an advanced code scan.
- Public production Home, Market, Live, Feed, Cart, Bazaar, PB Hub opened; no page exceptions or 5xx recorded.
- Signed-in check at localhost against the **shared live database**: Wallet usable with agreement notice, own listing pause/link, Orders, Messages, Vault, Appeals, Live open, locked Staff Portal code screen. These are NOT authenticated checks on the published origin.
- First public pause check used expired Sogeking listing (June expiry): public page correctly says unavailable before reaching pause read. Corrected check used currently public listing 4967bd89 and passed. No production code or data repair needed.
- Targeted account-deletion and readiness tests pass. Latest build entry checked after saved changes.
- 31 staff + 60 activity + 105 payout + 33 agreement isolated checks retained, not rerun unnecessarily.
- Actual payment/tax charge, withdrawal/bank payout, live video, messages sent, acceptance pressed, positive staff-code unlock/relock and two physical-device activity transitions were NOT exercised. Automated browser evidence never completes requirement 18.
- Performance advisor returned 9 non-security warnings on new payout policies (per-row auth checks/overlapping read policies). Access rules unchanged; optimize later, not an unapproved release change.

## Recovery / backups

Current live function bodies and policies matched the candidate originals before release. Individual migrations are transactional. On failure, stop; undo only failed package, then recheck protected-record fingerprints before proceeding.

1. Staff: staff-privilege-separation/rollback.sql restores exact old policies/access step; retains audit rows.
2. Activity: member-activity/recovery.sql restores touch_presence and dm_presence; closes new channels/entry points, keeps rows.
3. Payout: restrictions-recovery.sql FIRST, then rollback.sql. Keeps records and takes back nothing withdrawn. Restoring old eligibility percentages affects future availability, never already-paid money; coordinate with current Agreement 1.1 before using.
4. Agreement: seller-agreement-1-1/rollback.sql removes pause and flags without deleting listings, orders or acceptances.

Whole-release recovery: reverse package order, 4 -> 3b -> 3a -> 2 -> 1. Submit recovery files through migration tool, never manually alter migration history. No recovery was needed.

Lovable's published documentation states daily backups, up to roughly 14 days, at More -> Database -> Manage -> Backups. **No tool confirmed this project's latest actual backup or performed a restore rehearsal.** Do not claim a verified on-demand backup. Daily restore loses activity since that backup and interrupts the database; targeted record-preserving recovery is preferred. No user data exported.

## Readiness and remaining blockers

Business-system completion remains **11/18 = 61.1%**. Technical checks remain **67/79 = 84.8%**. The earlier chat's 12/18 and 68/79 increment for publication had no mapped checklist evidence; publishing is not a new system/check. This release removes deployment dependencies, not physical/device/provider proof. Four approved packages: **4/4 applied and verified**.

Remaining: on-request payout control and Manual schedule of active seller rlav, nine live Stripe notice types / correct source and signer, $9.50 correction (all separate approval); NY Registered in Owner Tax Center then destination-tax checkout; Bazaar test checkout to fulfillment (latest tracker says CJ access restored, do not re-request activation without fresh contrary evidence); real-device live/audio/chat/bid/reconnect/ending, two-account physical activity transitions, Android installed internal build; current Owner/Admin positive staff-code unlock/relock and latest-version advanced scan. MeekM's absent code never blocks launch; his Admin role/tab remain and he can set it later.

Owner's immediate account action: Sales & Wallet -> Review and accept Agreement 1.1; this restores the Owner's 10 open Marketplace listings without staff approval. TheOnePieceShop has 7 open listing rows paused; third seller has none. Expired/unpublished rows remain unavailable by their preexisting rules.

## Addendum — Dec 18 2026 13:10 UTC
- Owner confirmed on pullbidlive.com: Agreement 1.1 accepted, own listings restored automatically, personal staff code and Owner Portal work. @MeekM sets his code later (not a launch blocker).
- Owner added the nine payment notice types and checkout.session.expired to the primary real destination; read back from Stripe at 13:03 UTC: 15 events, enabled. Secondary destination unchanged (11).
- Unsigned requests to the real notice addresses are refused on the published site (400).
- Readiness unchanged: 11/18 and 67/79. Detail, the seller-account destination, payout control review, $9.50 and New York: financial-launch-verification-2026-12-18.md.

## Addendum — Dec 18 2026, hourly monitor approval
Owner confirmed Express features (full table in financial-launch-verification-2026-12-18.md). Managed hourly monitor job 39 created and read back; explicit live provider-read-only baseline at 13:21 UTC checked 3 accounts with 0 errors and 0 schedule changes: 0mnJ Manual, rlav Daily, 7npx Daily/unfinished. Only observation/audit rows written; no balances or withdrawal records changed. First scheduled callback completion pending. Instant Payout seller access and Smart Disputes auto-respond remain unverified; no account correction or sender activation approved. Readiness unchanged 11/18 and 67/79.

- 13:38 UTC: `SELLER_PAYOUT_CONTROL_RELEASED` stored (Owner authorization 13:33 UTC); in force only from the next publish. No Stripe account, payout, record or database changed. Detail: financial-launch-verification-2026-12-18.md, Addendum 2.

- 14:01 UTC after the Owner's publish: payout control in force; real signed seller notice accepted (200) with the new secret, bad signatures refused (400); 7npx set to on request automatically. rlav still daily because of a faulty "payout on its way" check, corrected in code and waiting on the next publish. Readiness unchanged. Detail: financial-launch-verification-2026-12-18.md, Addendum 3.
