# Master Requirements Registry — working status

Authoritative scope is the Owner's own documents, kept word for word: unified-master-work-order-dec10.md, unified-master-roadmap-corrections.md,
unified-master-corrections-1.md, unified-master-registry-instructions.md, unified-master-registry-corrections.md, unified-master-final-corrections.md,
unified-master-approval-dec10.md. This file only tracks status; it never narrows them.

Two separate columns, as the Owner required. **Built**: Not built / Partly built / Built. **Proven**: Not proven / Private rehearsal (throwaway database) /
Automated test / Seen on screen (which account) / Two accounts / Real phone. "Earlier report" means it was reported before Dec 10 18:57 UTC and has not been
re-checked in this assignment, so it is NOT counted as proven here. Nothing below is live unless it says so.

## Financial infrastructure
| Requirement | Built | Proven | What is left |
|---|---|---|---|
| Fee and penalty figures (2%/$10, 5%/$15, 80/20, fee offset, $194 example) | Built (src/lib/pickupProtection.ts + candidate database) | Automated test (17) + private rehearsal | Use them in checkout and refunds |
| One-time $5 seller fee after $50 shipped + Live; pickup-only exempt; never twice | Partly (candidate database step) | Private rehearsal | Confirm which live orders qualify; call it when a sale is paid; enrollment page and progress bar |
| Verification Fund | Partly (candidate ledger, summary, Owner outflow record) | Private rehearsal | Dashboard, provider bill import, free-allowance count, withdrawal history screen |
| Shipping Reserve | Not built | Not proven | Shipment-level reconciliation from existing label records; dashboard. No price or policy change |
| Seller debt, negative balance, recovery from earnings, withdrawal block | Built in candidate (withdrawal rule, recovery from available earnings, Seller Hub Amounts Owed, Owner Seller Debt view) | Private rehearsal (276) | Stripe transfer step in the team copy; on-screen run |
| Shipping shortfall recovery (seller pays undercharges; itemized; no duplicates; disputes) | Built in candidate `shipping-shortfall-recovery` + Amounts Owed section with Dispute | Private rehearsal (40) Dec 11 | automatic return of over-recovered amounts; Owner switch screen; on-screen run in the team copy |
| Shipping Reserve dashboard in Owner Finance (12 indicators, nine sections, reports, Owner-only withdrawals) | Built: screen + candidate `shipping-reserve` (37 checks) | Awaiting interactive testing and Owner approval; shows dashes live until the shipping packages are applied |
| Compensation Wallet (available, pending, reserved, redeemed, restored) | Partly (candidate) | Private rehearsal | Wallet page, checkout split payment, auto-apply setting, Live bid holds, refund restore, Owner liability dashboard; payment-provider and regulatory check |
| Unrecoverable processing cost to the responsible person | Not built | Not proven | Needs actual processor fee per payment and the disclosed terms |
| Five Owner Finance dashboards | Not built | Not proven | All five |

## Local Pickup
| Requirement | Built | Proven | What is left |
|---|---|---|---|
| Handover code (live since migration 0191) | Built, live, but no order can reach it yet | Private rehearsal (36) | Replaced by the stricter candidate below |
| Stricter handover: paid, ID, appointment, liveness, both arrived, buyer accepted, no hold or dispute, expiring single-use code, 5 tries/15 min | Partly (candidate) | Private rehearsal | Owner approval to apply; QR; screens |
| Appointments: 7/14 days, one free reschedule each with 12 h notice | Partly (candidate) | Private rehearsal | Screens, calendar (month/week/upcoming), reminders, chat card, deadline expiry handling |
| Address release 10 minutes before, removed after | Partly (candidate) | Private rehearsal | Screens; screenshot/copy protection per platform (web cannot block screenshots) |
| GPS arrival 300 ft / 30 m / 60 s; departure 500 ft | Partly (candidate) | Private rehearsal | Browser button; native geofencing needs new iOS and Android builds |
| "Can't find each other" 15 minutes, once | Partly (candidate) | Private rehearsal | Screen |
| Safety check-ins at 10/20/30 minutes; "I feel unsafe" | Partly (unsafe report only) | Private rehearsal | Server-timed prompts and notices; emergency screen |
| Inspection, Accept Item, Reject Item (11 reasons, photos optional) | Partly (candidate) | Private rehearsal | Inspection screen with purchase-time snapshot; evidence upload |
| No-show: report after grace, 24 h to explain, human decision, penalty, strike | Partly (candidate) | Private rehearsal | Refund execution, item back on sale, appeals, screens |
| Three strikes and suspension with review | Partly (candidate) | Private rehearsal | Block new pickup listings; strike expiry rules; screens |
| Listing pickup options (shipping / pickup / both) | Partly (candidate database + server code + seller screen in Pickup Sales) | Private rehearsal (database and app server code); screen not clicked signed in | Choice inside the listing form; badge on the listing page; pickup-only listings in search filters |
| Pickup checkout ($0 shipping, fee, tax by pickup place, policy box, ID before payment) | Partly (place + tax fixed before payment, itemized amounts, in candidate + server code) | Private rehearsal with a stand-in tax service | Checkout screens and payment session; needs Stripe Tax switched on (paid, Owner authorization) and the accountant's confirmation |
| Local Pickup Center (Explore Nearby, My Pickups, Pickup Sales, Pickup Calendar), Home row, map | Partly (four tabs; Explore Nearby by device location with automatic loading; seller places) | Explore Nearby proven through server code; page opens signed out; not clicked signed in | Home row, map, ZIP/city search (needs a geocoding source) |
| Seller Hub and My Orders pickup tabs with guided steps | Partly (code panel plus a link to the guided steps in Local Pickup) | Earlier report; link not clicked | Full tabs inside both pages |
| Admin Protection Center, 13 views | Not built | Not proven | All |
| Four-hour payout eligibility | Built in candidate and live step | Private rehearsal | Tier release, screening and debt recovery connection for pickup orders |

## Rest of the platform (unchanged scope; status carried from earlier work)
| Requirement | Built | Proven | What is left |
|---|---|---|---|
| Profile and Community post layout, date and time, compact announcements | Built | Seen on screen (Owner, visitor; computer and phone width) Dec 10 | Video proportions on a real device; Community page posts |
| Text, photo (up to six), ordinary video posts, GIPHY | Partly | Earlier report | GIPHY in posts/comments/Live chat; six-photo check |
| Reposts in Profile Posts and Community; undo; counters | Partly | Earlier report | Two-device check |
| Deleted content archive with the real files for Owner/Admin | Partly | Earlier report | File viewing and access log check |
| Followers and Following | Built | Earlier report | Automatic loading in the lists |
| Stories, Save to Profile default, collections | Built | Earlier report (38-check rehearsal, live 0181) | On-screen check of every collection action |
| Reels separate from Community | Built | Earlier report | Interest discovery check |
| Vault privacy, public discovery, bulk controls | Built | Earlier report | Grouped discovery check |
| Automatic Vault ownership (all divisions, multi-quantity, pickup) | Partly | Earlier report (27-check rehearsal, live 0178) | Multi-quantity, PB Hub, Bazaar, pickup paths |
| AI covers vs real photos | Built | Earlier report | Reuse across eligible listings |
| My Store and My Storefront open the same storefront | Built | Earlier report | Re-check |
| Storefront Trade (clickable, preselected proposal) | Built | Earlier report | Re-check |
| Inventory protection, competing offers restored with original timers | Partly | Two accounts Dec 10 (reserve and cancel only) | Competing-offer restoration |
| Trending (promotions only, countdowns) | Built | Earlier report | Reserved-item hiding |
| Recently Sold right after payment | Built | Earlier report | Re-check with a paid test order |
| Counteroffers (3, 30 minutes) and accepted-offer payment window | Built | Two accounts Dec 10 | Payment reminder and late-payment race |
| Seller Hub statuses (Awaiting Payment apart from Paid / Needs Shipping) | Partly | Earlier report | Separate tab |
| Cart and checkout | Built for shipping | Earlier report (test payments) | Pickup, wallet credit |
| Shipping rules | Built | Automated tests | No change allowed |
| Saved Center | Built | Earlier report | All item kinds |
| Home rows (all required sections, 10 per row, View All) | Partly | Earlier report | Local Pickup row; section audit |
| Automatic loading, no scrollbars, desktop arrows | Partly | Seen on screen Dec 10 (Vault, storefront) | Search, Followers, Saved |
| Navigation (computer and phone) | Built | Earlier report | Local Pickup and Wallet entries |
| Discover Live and weekly free promotion | Built | Earlier report | Real promotion run |
| Public broadcasting fix | Built | Automated guard test only | Real broadcast with a viewer |
| Private calls (direct and group) | Partly | Two accounts Dec 10 (ring, answer, end; no live sound) | Sound and picture, group of 3+, relay check, locked-screen ringing (new builds) |
| Messaging rules and shared content | Built | Earlier report | Two-device deletion sync |
| Personal staff codes | Built, live 0180 | Earlier report | Real staff enrollment and recovery |
| Historical reconciliation | Done earlier | — | PB-001000 and PB-001045 stay untouched until the Owner authorizes |
| Test accounts | Built | Checked in the live database Dec 10 | See audit in the completion notes |

## Genuine blockers and decisions
1. Appointment liveness needs a real provider. Stripe Identity is not yet used on this account (0 checks in test and live on Dec 10 2026); Stripe's page says the first 50 checks are free; the price after that was not confirmed from Stripe and must be read from the account before switching on.
2. Tax for a pickup must come from the exact pickup address before payment without showing it to the buyer; the live Stripe account still has no state registrations.
3. Native geofencing, locked-screen call ringing and camera QR on phones need new iOS and Android builds.
4. Owner decisions Dec 10 23:41 UTC, all now in the candidate and proven in the private rehearsal (271 checks) : check-in 15 minutes early; renewed code replaces the previous one; staff-approved extra reschedules; ID reverification on expiry, revocation, suspected fraud or changed identity details; meeting place and address-level tax fixed before payment. Also proven: simultaneous requests and duplicate money events (16 runs), Marketplace and Live regression on a copy of the live structure (12 checks). Not proven: any of it on the live database, signed-in screens, a real Stripe Tax answer, real liveness.
5. All three test accounts have the Admin role and approved-seller status; none has a completed government ID check, so none can pass pickup checkout until they verify for real (no bypass was added).

## Update Dec 10 2026 20:30 UTC (isolated only; nothing applied live)
| Area | Built | Proven |
| --- | --- | --- |
| Pickup protection database package | Single server off switch added; Owner finance totals step added; paid pickups finish while off | 148 database checks, including full switched-off handover; before/after snapshot shows only the two handover steps differ |
| App server code for pickup, wallet, debt, staff and Owner views | src/lib/pickupCenter.* | 36 connected checks against the rehearsal copy; 6 unit/contract tests |
| Local Pickup Center, guided pickup card | /pickup (My Pickups, Pickup Sales, Calendar; Explore Nearby empty until listings offer pickup) | Page opens signed out; signed-in flow not clicked on screen |
| Compensation Wallet, Seller amounts owed | /compensation-wallet, /seller/debts | Reads proven connected; pages open; not clicked signed in |
| Admin Pickup Protection Center (13 views) | /admin/pickup-protection | Role refusal and reads proven connected; not clicked signed in |
| Owner finance (Verification Fund, Seller Debt, Compensation Liability, Local Pickup Protection) | /admin/owner/pickup-finance | Owner-only refusal and ledger identities proven connected; not clicked signed in |
| Shipping Reserve | Not built (page says so) | — |
| Checkout, payouts, refunds, Live bids using these steps | Not built | — |
| Staff-approved reschedules and new ID checks | Controls in the Pickup Protection Center (Appointments, Strikes) | Proven through the server code against the rehearsal; not clicked signed in |
| Reminders (24 h, 1 h, address available, waiting alone, 48 h to deadline) and overdue sweep | Candidate database; scheduled route prepared in activation/ (not in the app) | Private rehearsal, repeat-safe; never scheduled |
| Seller debt recovery from payouts | Candidate: available earnings applied to debt (on request and on a schedule), withdrawals paused while a debt remains; app's withdrawal request calls it | Private rehearsal incl. ten recoveries racing ten withdrawal requests; NOT on the live database; Stripe transfer and refunds not connected |
