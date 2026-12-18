# Consolidated production fixes — completion report (Dec 18 2026, 23:50 UTC)

Environment: preview code only. Nothing published. No real payment, withdrawal, label or supplier order was started. No database change was applied. PB-001079 was not touched.

## Checks run
- Build and type check: pass (23:47 UTC).
- Automated tests (re-run at 23:53 UTC after independent-review fixes): 3,759 passed, 6 failed and 9 skipped, out of 3,774. All 69 focused payment/shipping/consolidated regression checks pass. 6 failures are in the sign-up/recovery email check (not changed by this work); 9 skipped as before.
- Database rehearsal (private copy, never the live database): auction-win-payment 22 of 22.
- Pages opened signed out (/, /orders, /cart, /store, /live): no page errors. No signed-in or device check was done.

## Built, not yet proven on real devices or with real money
| Area | What changed | Still needs |
| --- | --- | --- |
| Live payment | Card-only compact form, exact decline reasons, saved cards, retry / other card / new card inside the show, time left | A real declined card, phone and computer |
| Live wins | Never in the cart; Payment Required in My Orders; show name instead of "Bid #1" | A real unpaid win |
| Controlled testing | Auction wins follow the same approved-tester rule and limits as Marketplace | Production Testing switched on by the Owner |
| Sound and delay | Host sound meter and one-tap fix, viewer mute, lower-delay playback | Two devices, measured delay |
| Phone chat and host | Larger chat, enlarge button, message times, small Companion label | Real phones |
| Seller Hub | Action Center, section chips, source filter, progress, label-first, More actions | Seller walk-through |
| Sale alerts | Notice, popup, sound, counter, push only after payment | One real paid sale |
| Faster shipping | Real carrier rates, buyer pays the difference, label limited to that service | One real quote and label |
| Figures | Gross paid, refunds, net sales, fees, earnings apart | Owner review against PB-001079 |
| Profiles | Changes reach other open screens; optional Feed post | Two devices |

## Waiting on the Owner's release review
1. release-candidates/auction-win-payment — seller told "awaiting payment" instead of "Sold"; buyers cannot delete an unpaid win.
2. release-candidates/seller-rolling-tiers — tiers replace the weekly 5%/8% rule for future sales.
Until 1 is applied, sellers still get the old "Sold" notice when an auction ends and buyers can still delete an unpaid win.

## Not done
- Seller and host screen wording added here is English only.
- Readiness tracker unchanged: 11 of 18 categories; this work adds no "fully verified" item.


## Independent review follow-up — Dec 18 2026, 23:54 UTC
Both ranked findings corrected in saved preview code, not deployed:
- International shipping: each faster-service choice now records the original shipping per order. Changing to standard, submitting without a service, and reopening the delivery choices restore both shipping and total before clearing the service. Existing international choices without an original-price snapshot stop checkout rather than guess. Domestic combined shipping still runs. No real quote, checkout or label was initiated.
- Preferred card: a retry awaiting bank authentication no longer changes the preferred card. Only paid, authorized or processing results qualify.
Verification: 69 focused tests passed, including six added regression tests; latest platform build entry at 23:52:54 reports build OK. Full suite at 23:53:02: 3,759 passed / 6 failed / 9 skipped. The six existing email checks remain unresolved; this is not a fully passing suite.
Review open questions remain release risks, not verified defects: concurrent paid-sale notifications can race between read and insert; simultaneous auction payment attempts using different cards need a charge-lock/late-recovery verification. Neither is counted as verified safe. They need isolated concurrency checks before financial release; any database changes stay with the Owner's release review.
Physical-device, signed-in, real-bank and real-carrier checks remain pending. No increase to 11/18 readiness. No publication, live database mutation, provider purchase or change to PB-001079.
