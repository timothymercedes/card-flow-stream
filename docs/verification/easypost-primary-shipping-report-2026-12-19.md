# EasyPost primary shipping, Shippo backup — report (Dec 19 2026)

Owner approval: Dec 19 2026 12:37 UTC, test mode only. Scope, verbatim: docs/development/easypost-primary-shipping-2026-12-19.md.
Nothing was published. No real postage was bought, no wallet was funded, no paid service was activated, no existing
order was changed, Shippo was not removed, and the shared database was not changed.

## What was built
| Area | State |
| --- | --- |
| EasyPost connection (test key only; the real key needs the release setting `EASYPOST_LIVE_RELEASED` and is refused outside the app's own backend) | Built, tested |
| Label quotes for orders: EasyPost first, Shippo when EasyPost cannot quote | Built, tested in test mode |
| One-time label purchase with insurance and signature rules, cheapest-label rule and buyer-paid faster service | Built, tested in test mode |
| No duplicate purchase: one order lock for both providers; a purchase whose answer never arrived is settled by reading the shipment back; the backup is allowed only after a clear refusal and after the refused shipment is read back without postage | Built, tested |
| Label refunds go to the provider that sold the label; earlier Shippo labels stay with Shippo | Built, tested |
| Prepaid USPS letter postage for envelope orders (weight, size, thickness, flexibility, value, card-only, US-only checks; never upgraded to a package) | Built, tested in test mode; open to Owner/Admin accounts only while postage is test postage |
| Non-machinable surcharge only when the seller says the finished envelope is stiff, or its shape requires it (Owner rule 12:47 UTC) | Built, tested |
| Letter mail scans are information only; they never mark an order shipped or delivered and never start a payout | Built, tested |
| Signed EasyPost tracking and refund notices (`/api/public/hooks/easypost-tracking`) | Built, tested with signed sample notices; not registered with EasyPost yet |
| Shipping ledger: every postage purchase and confirmed refund, once | Built, tested. Also fixed: Shippo label purchases were not reaching the ledger because the label-cost table is not installed |
| Owner panel (Admin → Shipping health): both providers, mode, reachability, wallet, spending, failed transactions, reconciliation, on/off | Built, checked in the preview as the Owner |
| Owner on/off switches stored in the database | Prepared and rehearsed (28 checks), NOT applied — needs approval |

## Not built in this round
- The correct envelope cost shown to the buyer before checkout by machinability. Checkout still charges the $0.80
  card rule; a listing does not yet record whether the packed envelope is stiff, so checkout cannot know.
- PB Trade labels (each trader pays by card) still use Shippo only.
- Checkout shipping estimates still ask Shippo; test-mode package rates were identical at both providers.
- Bundled orders (several orders in one envelope) with one letter postage.
- Translations of the Owner panel (English only, like the rest of Owner Finance).

## Test results
| Check | Environment | Result |
| --- | --- | --- |
| `src/test/shippingProviders.test.ts` (42 tests) | Automated, stand-in carrier | Passed |
| `scripts/easypost-test-mode/run.ts` (28 checks, `last-run.txt`) | EasyPost TEST mode, in-memory records, 12:58 UTC | Passed |
| `release-candidates/shipping-providers/run.sh` (28 checks) | Throwaway local database | Passed |
| Owner panel | Preview, signed in as the Owner | Passed |
| Seller printing an envelope label or package label on a real order | — | Not run: it would write to a real order |
| Real postage, real wallet, real tracking notice, real refund | — | Not run: needs approval and the real key |

Test-mode figures are simulated, not production quotes: letter 1 oz $0.78, 2 oz $1.07, 3 oz $1.36, 3.5 oz $1.65;
1 oz stiff (non-machinable) $1.27; 6 oz package with signature $11.36 plus $1.50 insurance on $150.

## Findings that need EasyPost's direct confirmation
1. **Buying postage for independent sellers.** EasyPost documents an "EndShipper" arrangement "for platforms
   purchasing postage on behalf of their users" and says it only works for accounts enrolled in it (contact
   sales). The test key accepted an EndShipper record, which proves nothing about the production account. Ask
   EasyPost: may PullBid Live buy USPS postage from one wallet for labels whose sender is an independent seller,
   and must each seller be registered as an EndShipper? This corrects the earlier statement that no restriction applies.
2. **Fees.** Test mode showed a $0.00 label fee. EasyPost's API terms say a service fee per label or a
   subscription applies under the account's order form. Ask for the production per-label fee and the insurance rate.
3. **Letter refunds.** In test mode EasyPost refused to refund letter postage ("shipment cannot be refunded")
   while it accepted a package refund. Ask whether unused First-Class letter postage is refundable.
4. **Rate limit.** The test account was rate-limited (HTTP 429) after about 25 requests in two minutes. Ask for
   production limits. A refused quote already goes to the backup for packages.
5. **Letter tracking.** Letters have no acceptance scan and USPS does not publish letter scans on usps.com;
   scans arrive only through EasyPost. This is why they are never used as delivery proof.
6. **Wallet balance** can be read only with the real key, so the panel shows a dash in test mode.

## Owner decisions still open
- Approve the provider-switch database change (release-candidates/shipping-providers).
- Who is charged when a stiff envelope costs more than the $0.80 the buyer paid: recorded for review, nobody is charged.
- PB-001079 and its $0.80: untouched.

## Production verification checklist (after approval; each step with the real key)
1. Store `EASYPOST_API_KEY` (starts EZAK), then set `EASYPOST_LIVE_RELEASED` to `true`. Confirm the panel shows "Real postage" and a wallet balance.
2. Confirm in the EasyPost dashboard that USPS is active on the wallet, and get EasyPost's written answer on EndShipper and fees.
3. Fund the wallet with a small amount by bank transfer; confirm the panel balance matches the dashboard.
4. Actual rates: quote one 6 oz package and 1, 2, 3 oz letters for a real address pair; compare with Shippo and the USPS price list.
5. Prepaid envelope: one real order under $20, flexible envelope; print, mail, confirm the envelope arrives without postage due; confirm the order stayed "to ship" until the seller confirmed mailing and that a delivery scan did not release the payout.
6. Stiff envelope: repeat with a stiff envelope; confirm the surcharge was charged and recorded.
7. Tracked package: one real order; label, carrier acceptance scan, delivery; confirm the 4-hour payout wait started from the carrier's delivery only.
8. $100+ package: confirm insurance for the full value and signature confirmation on the label.
9. Tracking notices: create the EasyPost webhook for `https://pullbidlive.com/api/public/hooks/easypost-tracking` with a secret stored as `EASYPOST_WEBHOOK_SECRET`; confirm an unsigned post is refused (401) and a real notice is recorded once.
10. Refund: buy and refund one unused package label; confirm the ledger shows the refund only after EasyPost confirms it.
11. Failover: switch EasyPost off in the panel, buy one label through Shippo, switch it back on; confirm earlier orders are unchanged.
12. Reconciliation: the panel's "Purchases without a ledger line" is 0, and the wallet's transaction list matches the ledger's postage lines to the cent.

## Completion round — Dec 19 2026, 13:09–13:25 UTC (test mode; nothing published; no real postage; no database change)

Built
- Checkout rule (src/lib/shippingRules.ts): a raw card in a top loader is ordinary letter postage. The non-machinable surcharge ($0.49) is charged only when the seller ticks "the packed envelope will be stiff" on the listing (product_details.envelope_stiff). A letter envelope is used only up to 3.5 oz, 1/4 inch and under $20; beyond that the cards ship tracked. Applies to Marketplace, PB Store, accepted offers and Live wins through the one rule engine.
- One prepaid letter postage for several open envelope orders of the same buyer and address (Smart Bundle): every order locked, one ledger line, none marked shipped; refund refused once any was mailed.
- Checkout estimates and PB Trade labels ask EasyPost first, Shippo second. A trade is always a tracked package. An unconfirmed trade purchase is never refunded or re-bought elsewhere; pressing the same option again finishes it without a second charge.
- EasyPost notices now also record PB Trade delivery (real notices only).
- A provider on a test key is never used while the other provider is on a live key.
- Fault fixed: shipping alerts used a severity the alerts table refuses, so they were lost. They are now saved.
- Postage above the buyer's shipping payment is recorded for Owner review with who owes it (seller for an undeclared stiff envelope or free shipping). Nothing is deducted.

Results
- Full suite: 478 files, 3,993 passed, 9 skipped (isolated payment tests that need a throwaway database), 0 failed.
- EasyPost test mode: 40 of 40 checks (scripts/easypost-test-mode/last-run.txt). Simulated prices: 1 oz $0.78, 2 oz $1.07, 3 oz $1.36, 3.5 oz $1.65, 1 oz stiff $1.27; bundle of two orders $1.07; trade package from $7.05.
- Buyer charge against postage: 1–2 cards $0.80, 3–4 $1.09, 5–6 $1.38, 1 stiff $1.29 — each covers the postage.

Not checked
- The listing form tick in the preview (form locked for the Owner account there); printing on a real order or trade; anything with real postage.

Assumption to confirm
- Six top-loaded cards as the most one letter envelope holds (0.06 in per top loader, two side by side per layer, 0.02 in of paper).

