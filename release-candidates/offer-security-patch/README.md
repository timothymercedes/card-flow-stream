# Emergency security patch — for separate production approval

Prepared Dec 8 2026. **Not applied.** Nothing on the live site, its database or any real record was changed.
The patch is independent of the 17-item Master Platform package: it adds no feature, no table and no column,
and each of its five parts can be approved, applied and undone on its own.

## What it closes

| Part | File | Open on the live site today | After the patch |
| --- | --- | --- | --- |
| 1 | `01_offers_browser_guard.sql` | A seller's browser can rewrite any part of a buyer's offer: raise the amount that will be charged, mark it accepted, reopen it, move it to another buyer or listing. | A browser can only decline a pending offer. Amounts and outcomes change only inside the existing acceptance and release steps. |
| 1 | same file | A buyer's browser can create an offer that is already "accepted", at any amount and date; checkout charges the newest accepted offer. | A new offer always starts pending, is dated by the database, goes to the listing's real seller, never to one's own listing. |
| 2 | `02_listing_bids_browser_guard.sql` | Any signed-in browser can write a bid record directly (no real bid), ending Buy Now on someone else's auction and sending false "outbid" notices; a seller can bid on their own auction. | Bids are recorded only by the Bid button's existing step. |
| 3 | `03_giveaways_server_draw.sql` | The giveaway winner is picked in the host's browser. The host can name anyone (even someone who never entered), replace an announced winner, or create a giveaway already "won"; nothing records the earlier result. | The winner is drawn once, by the database, at random among the people who entered (one chance each, name taken from the account). A browser can never write, change or clear a winner or reopen a finished giveaway. Every winner — and any later authorised correction — is written to the permanent audit record with the previous result. |
| 4 | `04_stream_tips_browser_guard.sql` | A member's browser can record a Live tip as paid, for any amount, with no payment, or mark its own unpaid tip paid. | Tips are written only by the server when a payment starts and marked paid only by the signed payment notice (as every real tip already is). |
| 5 | `05_insurance_claims_browser_guard.sql` | A seller's browser can set the outcome of its own shipping-insurance claim and rewrite the claimed and reimbursed amounts. The outcome drives the order's payout hold and reimbursement credit. | A claimant can only edit the description/reason while waiting and submit a draft. Outcomes, amounts and reimbursements are set only by staff decisions on the server. |

Parts 4 and 5 were found in the wider review you asked for (orders, auctions, trades, refunds, giveaways,
rewards, seller balances, outcomes). They follow the same pattern and are included as separate parts so you
can approve or decline them individually.

## Offer lengths

The patch keeps exactly the five lengths buyers choose today: **1, 2, 6, 12 or 24 hours**. The database
stamps the expiry itself from its own clock. Anything longer than 24 hours, already expired, or with no chosen
length is refused. No 48-hour policy is introduced: an old 48-hour column default exists in the live database
today, the patch leaves that column untouched, and it can no longer be reached from a browser.

## Giveaways: disqualification and redraw

No screen lets a host redraw or substitute a winner, before or after this patch is applied. A redraw or
disqualification can only be carried out by PullBid Live through the trusted server, and the audit record
then keeps the original winner, the replacement and when it happened. The patch does not add a redraw
screen (that would be a new feature and needs your policy decision on who may authorise one).

## Proof (isolated rehearsal)

`bash run.sh` builds a throwaway copy of the live database structure (no live rows, never connects to the
live database) and runs **133 checks, all passing**:

- 14 "before" checks proving each gap is real on today's rules.
- Offers: 13 seller-side refusals, 10 buyer-side refusals, 10 offer-length checks, 14 normal-workflow checks
  (Make Offer, Decline, bulk decline, Accept, hold, buyer cancel, timed release, who sees what).
- Bids: 10 checks (direct writes refused; Bid button, Buy Now, bid history unchanged).
- Giveaways: 31 checks (winner cannot be written, replaced, renamed or cleared; no reopening; open, join,
  one entry each, drawing animation, Draw, End, no-entry ending all still work; audit record kept and cannot
  be edited by a host; an authorised correction keeps the original result).
- Tips: 6 checks. Insurance claims: 13 checks.
- Simultaneous actions: editing an offer while it is being accepted; two Draw presses plus a browser edit at
  the same moment (exactly one winner, recorded once).
- Undo: 6 checks.

## Undo

`rollback.sql` removes only the guards and the draw function. It deletes nothing and changes no record, so
it is safe to run at any time, including after real activity: offers, bids, winners, tips, claims and audit
entries written while the patch was applied all remain.

## App changes that go with it (Preview only, not published)

- The giveaway Draw button now asks the database to draw. If the patch is not applied yet it detects that
  and behaves as today, so the app works before and after approval. Part 3 should be applied before or
  together with publishing; once applied, the published app must include this change or the Draw button
  will be refused.
- No other screen needs to change: Make Offer already sends 1, 2, 6, 12 or 24 hours; tips and claims are
  already written by the server.

## Found, not changed by this patch

- **Giveaway prize orders (existing fault, not a security gap):** after a draw, the step that adds the free
  prize to the seller's orders is refused by an existing order rule ("Orders must be created unpaid"). No
  giveaway has ever been drawn on the live site, so nobody has met it. It needs a small separate fix.
- **Cancellation requests:** the buyer or seller on an order can edit any part of a cancellation request
  record (status, reason, message thread). The order itself is cancelled only by the checked server step, so
  no money moves, but the record can be made to say something untrue. Needs a careful guard because both
  sides legitimately write to it.
- **Sale receipts in Live:** a seller's browser can create a receipt record for any amount for a buyer they
  have sold to before. Display only; no charge is made from it.
- **Prize wheels:** like giveaways, the wheel result is produced on the host's side. Needs your decision
  whether wheels must also be drawn by the database.

## Order of application (when approved)

1. Parts 1, 2, 4, 5 in any order — no app change needed.
2. Part 3 together with publishing the app change above.
