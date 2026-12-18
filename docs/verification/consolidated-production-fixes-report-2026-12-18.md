# Consolidated production fixes — completion report (Dec 18 2026, 23:50 UTC)

Environment: preview code only. Nothing published. No real payment, withdrawal, label or supplier order was started. No database change was applied. PB-001079 was not touched.

## Checks run
- Build and type check: pass (23:47 UTC).
- Automated tests: 3,759 of 3,768 pass; 17 new tests for these rules pass. 6 failures are in the sign-up/recovery email check (not changed by this work); 9 skipped as before.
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
