# Shipping completion report — Dec 19 2026 (Owner directive 13:29 UTC)

Environment: saved project (preview), EasyPost TEST key, Shippo TEST key. Nothing published. No real postage, no wallet
funded, no paid service, no existing order changed, no database change.

## Built in this round
- Live shows: a "Stiff envelope" package. The buyer sees and pays the USPS surcharge ($0.49) once per envelope; each
  win keeps the package recorded when it was won; tracked packages and cards of $20 or more never carry it.
- Seller shipping profiles at Marketplace and PB Store checkout: free shipping, a reached spending threshold and a
  running promotion lower the buyer's shipping. Always seller-funded, one seller and one profile per package, rule
  price when the profile cannot be read, recorded on the order's history.
- Faster delivery choices at checkout ask EasyPost first and Shippo second. Letter services are never offered. A test
  key never quotes beside a live key.
- Independent review: 4 findings (2 medium, 2 low), all fixed: backup quote respected the test/live rule; a partial
  seller discount on an envelope is booked against the seller; letter filter; exact stiff package name.

## Results
| Check | Result |
| --- | --- |
| EasyPost test mode, re-run after the earlier review fixes (13:31 UTC) | 40 of 40 |
| EasyPost test mode with this round's 3 new checks (13:43 UTC, last-run.txt) | 43 of 43 |
| A run at 13:39 UTC | 3 failed while the test account was limiting requests and one test label was refused; no label or charge resulted; passed on re-run |
| Full regression suite (13:44 UTC) | 4,008 passed, 0 failed, 9 skipped (isolated payment tests that need a throwaway database) |
| Shipping Center, Owner providers panel, cart — 1280 and 420 pixel screens, signed in as the Owner | Passed, no sideways overflow |
| Listing form stiff tick; Live room package buttons | Not checked in a browser (Owner account has no payout connection; no show started). Automated tests only |

Simulated test-mode prices (not production quotes): letter 1 oz $0.78, stiff 1 oz $1.27, Priority Mail $14.33,
Ground Advantage $7.05–$7.21.

## Shipping parts: 21 of 24 built and passing in test mode; 0 of 24 verified with real postage
Built and passing: prepaid envelope postage; top-loader eligibility; package labels; combined shipping; provider
failover; seller profiles; promotions; tracking notices; delivery notices; shipping deadlines; label cancellation;
refunds; insurance; signature; reconciliation; Smart Bundles; faster delivery choices; PB Trade labels; PB Bazaar kept
on supplier shipping; Owner Finance panels; computer and phone layouts (three screens).
Not complete: translations of the Shipping Center, Live package buttons and Owner panels; recovery of seller-owed
postage from earnings (prepared rules, not live); stored provider on/off switches (awaiting approval).

## Financial and security points still open
1. Seller-owed postage (free shipping, promotions, undeclared stiff envelopes) is recorded, not collected. Until
   recovery from earnings is approved, PullBid Live fronts that postage.
2. Unassigned shipping money policy (what happens to shipping paid when no postage is bought) is undecided.
3. EasyPost must confirm: buying for independent sellers, production fee per label, letter refunds, rate limits.
4. EasyPost tracking notices are not registered; no signing secret is stored.
5. PB-001080 (unpaid Live win) shows $0.78 from the show's old price; the card rule charges $0.80 at payment. Not changed.

## Production and physical tests still required
The 12-step checklist in easypost-primary-shipping-report-2026-12-19.md, plus: one Live win under the stiff envelope;
one order with a seller promotion; one faster-service order printed through each provider; one bundled envelope.
