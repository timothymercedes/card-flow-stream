# PullBid Live — team testing guide

For the Owner and the authorized team, in the separate team test project only. Everything there is practice:
payments are Stripe TEST payments, labels are Shippo TEST labels, and carrier or identity results that are
simulated are labelled "simulated". Nothing you do there reaches real customers, real money or the live site.

## Before you start
- Use the test project's address, not pullbidlive.com.
- Sign up with your own email; tell the Owner which account is yours so it gets its role (buyer, approved seller, staff, Admin).
- Test card: 4242 4242 4242 4242, any future date, any 3-digit code, any ZIP. Declined card: 4000 0000 0000 0002.
- Work in pairs where a step needs two people (buyer and seller, two bidders, both sides of a pickup).
- Use a computer and a phone browser; note which one you used.

## How to record a result
Open `team-test-checklist.md`. For each line write Pass, Fail or Needs improvement, your initials, the device,
and for anything other than Pass: what you did, what you expected, what happened, and the order number or
page address. One line per attempt; do not overwrite someone else's result.

## What to test, in this order
1. Sign-up, sign-in, profile basics.
2. Marketplace Buy Now: cart, checkout, payment, confirmation page, order in My Orders, sale in Seller Hub.
3. Marketplace offers: offer, counteroffer (30-minute window, three buyer counteroffers), accept, pay inside the payment window, cancel, expiry.
4. Marketplace auction: two bidders, outbid notice, end, winner pays; Buy Now and offers lock after the first bid.
5. Live Auction and Live Smart Checkout: seller goes live, bids, win, payment, combined shipping for the same seller.
6. Vault offers: single item and whole Vault; accept, pay, item moves to the buyer's Vault as restricted until delivery.
7. PB Hub and PB Bazaar: cart, Buy Now, checkout (no bids, offers or trades there).
8. PB Trade: propose, counter, both confirm, each sender buys their own label.
9. Shipping: seller buys a label, tracking shows, simulated delivery, payout countdown; 1-2 cards $0.80, 3+ by weight, general merchandise by carrier rate; a label that costs more than the buyer paid appears in Seller Hub → Amounts Owed.
10. Local Pickup: listing offers pickup, Explore Nearby by city or ZIP, checkout with $0 shipping and the protection fee, appointment, ID and live check (simulated), arrival, inspection, Accept Item, one-time code, receipt; no-show report; reschedule.
11. Refunds, cancellations, disputes and appeals on one order of each kind.
12. Owner and staff: orders, finance pages, Pickup Protection Center, Test accounts, content archive, staff codes.
13. Community, Stories, Reels, messages, calls, notifications — one pass each.

## Rules that must hold (report at once if one does not)
- A payment never shows as paid without the order appearing for both buyer and seller.
- Totals on the confirmation match checkout exactly (item, shipping, tax, fees).
- A seller never sees a buyer's address after it is no longer needed; a buyer never sees a seller's exact pickup address before it is released.
- PB Hub and PB Bazaar never show bids, offers or trades.
- Trade screens never show the other person's values.
- Nothing asks for a real card, a real bank transfer or a real label.
