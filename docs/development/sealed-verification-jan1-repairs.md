# Repairs to the nine failures of the sealed signed-in verification (Jan 1 2027)

Source: report commit `3adbc94b` in the sealed draft (never accepted; its test-only migration 0312 was not copied).
Main only. No database change. No money, payout, charge, label or notice was made.

| # | Failure | Repair | Automated evidence |
| --- | --- | --- | --- |
| 1 | Refused order correction overwrote the saved profile address | The order panel's address form no longer writes the profile at all (`profileSave={false}`); the correction itself is unchanged | `sealedFindingsJan1.test.ts` 1 |
| 2 | Prepare Package read "Not recorded" after reload | Ticked by the packed mark, or by a label bought here for package details saved on the order; never by a typed tracking number, scan or delivery | same file, 2 |
| 3 | Awaiting Payment 0 while an accepted offer waited; paid offer under Accepted Offers | One entry per sale: accepted and unpaid under Awaiting Payment (with pay-by time), paid under Completed Sales; the Accepted Offers section is gone | same file, 3; `sellerSales.test.ts` |
| 4 | Buyer saw "Seller shipping contribution" | Line removed; postage cost removed from the choices sent to the buyer, from the quote they carry (now encrypted) and from the saved delivery choice | same file, 4; `buyerDelivery.server.test.ts` |
| 5 | Refunded, unshipped unit neither in stock nor under Eligible Items to Repost | Listed there; the seller's repost credits stock once (conditional update, recorded per order, floor at standing sales) | same file, 5 (multi-quantity, retries, refusals) |
| 6 | "−$0.00" | Every deduction line prints "$0.00" when zero | same file, 6 |
| 7 | Withdrawal accepted although the destination could not be shown | No request without a confirmed masked destination; server checks it at request and before sending | same file, 7 and 7b; `withdrawalRequest.test.ts` |
| 8 | Pickup Finance / Pickup Protection said "Couldn't load" | The usual staff code screen is shown, then the page loads | same file, 8 |
| 9 | Prompt close button unnamed and 22 px | Named, 44 px, Escape closes; both buttons 44 px | measured in the sealed re-run |

Low-risk notes also repaired: footer links 44 px (measured 28 links, 44 px, phone and desktop), the order address
button hidden once a label or envelope exists, the wallet page tells a non-seller it is a seller page and no longer
nests two main regions, the "30 minutes" comment in the expiry check.

Not changed: the timed release of unpaid accepted offers (its setting `ACCEPTED_OFFER_EXPIRY_FROM` exists on the
project by name; value not read), cancelling unpaid sales and reposting after it (`SELLER_CANCEL_REPOST_RELEASED` is
not among the project's settings, so those two actions stay closed), Local Pickup (off), withdrawal fees (none).

Isolated harness: `scripts/withdrawal-execution/run.ts` now records the confirmed destination before each request, as
the app does.
