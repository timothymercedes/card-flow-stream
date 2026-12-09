# Emergency security package — for separate production approval

Prepared Dec 8 2026 (extended the same day with the Owner's five decisions). **Not applied.** Nothing on the
live site, its database or any real record was changed. The package is independent of the 17-item Master
Platform package and does not wait for it. Each of its eleven parts can be approved, applied and undone on its
own, except where a dependency is stated.

## Final list of database changes (in order)

| # | File | Needs | Adds |
| --- | --- | --- | --- |
| 1 | `01_offers_browser_guard.sql` | — | 1 guard |
| 2 | `02_listing_bids_browser_guard.sql` | — | 1 guard |
| 3 | `03_giveaways_server_draw.sql` | app change A | draw step, 1 guard, permanent winner record |
| 4 | `04_stream_tips_browser_guard.sql` | — | 1 guard |
| 5 | `05_insurance_claims_browser_guard.sql` | — | 1 guard |
| 6 | `06_giveaway_redraws.sql` | part 3, app change B | 2 record tables, 5 steps |
| 7 | `07_prize_wheel_server_spin.sql` | app change C | 1 record table, spin + result steps, 3 guards; retires 1 faulty rule |
| 8 | `08_order_cancellations_browser_guard.sql` | — | 1 guard |
| 9 | `09_receipts_browser_guard.sql` | — | 1 guard |
| 10 | `10_giveaway_prize_orders.sql` | part 3 | 1 register table; adjusts 2 existing functions |
| 11 | `11_break_wheel_server_draw.sql` | app change D | permanent draw snapshots, protected start/settle/dismiss, audience-checked animation, browser guard |

Production feature-disable: `recovery.sql`; re-enable: `recovery-undo.sql`. Both preserve guards and all records. `rollback.sql` is now explicitly rehearsal-only and refuses without the rehearsal marker.

## What each part closes

| Part | Open on the live site today | After the package |
| --- | --- | --- |
| 1 Offers | A seller's browser can rewrite any part of a buyer's offer, including raising the amount charged or marking it accepted. A buyer's browser can create an offer that is already accepted at any amount. | A browser can only decline a waiting offer. New offers start waiting, dated by the database, to the listing's real seller, lasting 1, 2, 6, 12 or 24 hours only. |
| 2 Bids | Any signed-in browser can write a bid record with no real bid, ending Buy Now on someone else's auction. | Bids are recorded only by the Bid button's existing step. |
| 3 Giveaway draw | The winner is picked in the host's browser; the host can name anyone, replace an announced winner, or create a giveaway already "won". | One draw, by the database, at random among real entrants. A browser can never write, change or clear a winner. Every winner and every later change is on the permanent record with the previous result. |
| 4 Tips | A browser can record a Live tip as paid with no payment. | Tips are marked paid only by the signed payment notice. |
| 5 Insurance claims | A seller's browser can set the outcome and reimbursed amount of its own claim. | Outcomes and amounts are set only by staff decisions on the server. |
| 6 Giveaway redraws | No controlled way to redraw exists; the only way to change a winner was the browser edit closed by part 3. | A host may ask, with one of six listed reasons and a written explanation. Only the Owner, or an Admin the Owner has authorised, can decide — never for a giveaway they hosted, requested, entered or won. On approval the database draws the replacement at random from the other real entrants (never the host, the original winner or anyone already replaced). |
| 7 Prize wheel | The landing slot is chosen in the browser. The host can write any slot, record a win for anyone, record it twice, or change odds mid-spin. **Also: since May 11 2026 a faulty rule makes the database refuse every wheel edit, so the wheel cannot be spun at all (last spin on record: May 5).** | The database locks and copies the slots and odds, picks the slot, and records the result once from that copy; the winner is read from the show. The screen only plays the animation. Replays and repeated presses record nothing new. The faulty rule is retired, so the wheel works again. |
| 8 Cancellation requests | The buyer or seller can rewrite every part of a request: accept their own request, write a staff decision, change the reason or requester, backdate it, erase the other person's messages. | Each person can add their own messages, withdraw their own request, answer the other's, or ask PullBid Live to step in. Accepting is possible only once the order really was cancelled by the existing cancel step. Owner/Admin decisions work as today and carry the deciding account. Finished requests cannot be reopened; times are stamped by the database. |
| 9 Live sale receipts | A seller's browser can create a receipt for any amount with no sale behind it. | Receipts are written only by auction settlement. The sale record itself (winning amount, shipping, tax, charged total, commission, payout, payment status, buyer, payment references, refund amount) was re-checked: it already refuses every browser change and logs every payment change; that existing rule is unchanged. |
| 10 Giveaway prize orders | The step that puts the prize in the host's orders has never worked: the general order rule refuses it (0 prize orders for 18 giveaways). | A narrow server-side step creates one no-charge prize order per giveaway after verifying host/winner, that the winner really entered, the show, host-covered shipping, no waiting redraw and no existing prize order. The general order rule gains one exception that only this step can satisfy; ordinary purchases are checked exactly as before. |

## Redraw record (part 6)

Each request permanently keeps: original winner, reason and explanation, requesting member, deciding staff
member and in what capacity (Owner / authorised Admin), request and decision times, decision note,
replacement winner, number of entrants drawn from, any cancelled prize order, and every notice sent (to staff,
original winner, new winner and host). Nobody — staff and the trusted server included — can delete a request
or rewrite its original winner, reason or requester. The winner change itself is also written to the audit
log by part 3. A prize already shipped to the original winner blocks a redraw; an unshipped prize order is
cancelled (not deleted) and the new winner gets their own.

## Part 11 — Break Wheel (Dec 8 extension)

The live read-only review confirmed the host chooses the result in its browser. The existing paid-slot guard
checks entitlement but does not choose the result or protect the final displayed name. Part 11 selects from
verified paid slots in the database, snapshots configuration and account-derived names, locks configuration
while spinning, rechecks paid entitlement before announcement, and records one result/announcement.
No payment, reward, ownership or inventory writes are added. An empty configured wheel remains an explicitly
labelled no-reward preview; unpaid reservations never qualify as preview or wins.

Request identifiers make retries idempotent; another start is refused while the display is pending. A resumed
host can finish the existing draw. Draw snapshots cannot be rewritten, deleted or truncated. The animation
projection rechecks the existing show audience and exposes no order ids, buyer ids or money fields.

## Proof — isolated rehearsal

`bash run.sh` builds a throwaway copy of the live database structure (real columns, functions and rules; no
live rows; never connects to the live database) and runs **400 checks, all passing**, as each real role:
visitor, buyer, seller/host, uninvolved member, Admin, authorised Admin, Owner and the trusted server.

- 24 "before" checks proving each gap (and the two existing faults) on today's rules.
- Parts 1–5: 111 checks (unchanged from the first review, plus the prize step now succeeding).
- Part 6 redraws: 51 checks. Part 10 prize orders: 30 checks. Part 7 wheel: 53 checks.
  Part 8 cancellation requests: 33 checks. Part 9 receipts and sale record: 23 checks. Package hygiene: 4.
- Simultaneous actions (8): offer edit vs acceptance; two draws plus a browser edit; three prize-order
  requests at once (one order); approve + decline + approve of one redraw at once (one decision); three spins
  at once plus an odds change (one draw, on its recorded odds); two result requests plus a new spin (one
  result); withdraw vs decline of one cancellation request (one outcome).
- Existing workflows proved unchanged: Make Offer, Decline, bulk decline, Accept, buyer cancel, timed release,
  bidding, Buy Now; opening, joining, drawing and ending giveaways; wheel set-up, slots, spin time, viewer
  spins, Keep/Remove, Reset; filing, messaging, withdrawing, answering, escalating and staff-deciding
  cancellation requests, the seller's immediate cancel and the scheduled job; ordinary and server-created
  orders; receipts from settlement.
- Fingerprints (4): the functions the package touches or relies on are byte-for-byte the live ones before it starts.
- Undo (21): every guard and step gone; **every record in 17 tables identical row for row before and after
  the undo**; row rules and triggers identical to before the package; the two adjusted functions and two
  others byte-for-byte equal to the live ones (fingerprints read from the live database).

Not covered by this rehearsal: clicking through the screens while signed in. The isolated environment is a
database, not a full copy of the site, so signed-in screen testing still has to be done in Preview after
approval (Preview shares the live database, where these steps do not exist yet).

## App changes that go with it (in Preview, not published)

- **A. Giveaway Draw** asks the database to draw (part 3).
- **B. Redraws**: "Request a redraw" under the winner for the host; Admin → Giveaway Redraws for decisions,
  history and (Owner only) which Admins may approve (part 6).
- **C. Prize wheel**: SPIN asks the database for the result and then records it; Reset first records a
  finished spin nobody recorded (part 7).

- **D. Break Wheel**: protected start, audience-filtered snapshot animation, completion and dismissal;
  reopens an existing draw after interruption. Unlike earlier controls, it has **no unsafe browser fallback**.
  Until part 11 is installed, attempting a Break reveal reports it unavailable instead of inventing a result.

Earlier A–C controls retain their documented missing-step compatibility; permission refusals never fall back.
The secure recovery revokes new entry points, so fallback never applies to recovery refusals.
Cancellation requests, receipts, tips, claims, offers and bids need no app change.

## Deployment sequence (when approved)

1. Publish the app (changes A–C are harmless before the database steps exist).
2. Apply parts 1, 2, 4, 5, 8, 9 — any order, no dependency.
3. Apply part 3, then part 10, then part 6.
4. Apply parts 7 and 11 with their reviewed app changes.
5. Owner opens Admin → Giveaway Redraws and authorises the Admins who may approve.
6. Signed-in check in Preview: one giveaway (draw, prize order, redraw request, decision) and one wheel spin
   on a private test show, using test accounts only.

Applying the database parts before publishing would close the gaps sooner but, until the app is published,
the old Draw and SPIN buttons would be refused (the wheel is already not working today).

## Data-preserving recovery

Use `recovery.sql` in production: revoke new draw/redraw/prize-order entry points, retain all security guards,
allow completion of already-started draws, and keep every record unchanged. `recovery-undo.sql` restores only
reviewed grants. Four explicit recovery checks prove refused new starts, blocked browser result edits,
unchanged rows and safe re-enablement. Full reversal now refuses outside an explicitly marked rehearsal;
it is not a production recovery option because restoring old permissions would reopen known vulnerabilities.

## Latest verification and limitations
- Eleven-part rehearsal: **400/400 passed**, including two new concurrent Break Wheel scenarios.
- Read-only live fingerprints: both existing Break guards match the snapshot before and after rehearsal.
- Application regression suite: **2,141 passed; 9 skipped** (private isolated payment backend required).
- Current preview compilation: clean.
- Attempted desktop/phone browser visit used an invented show id absent from the shared database and remained
  at Loading. **This is not evidence of a working signed-in Break Wheel.** No real show or customer record was changed.
- Required before release readiness: full authenticated app → isolated database → UI result readback, interruption,
  multi-device audience and native/browser verification. The local SQL rehearsal is not a hosted isolated app.
- Security package remains independent and available for separate approval; no deployment is authorised.

## Still open, reported for decision

- **Break Wheel signed-in integration verification**: requires a private isolated application backend; part 11 is tested in SQL isolation, not released.
- **Set-completion reward wheel**: already drawn inside the database, one spin per completed set; unchanged.
- **Nine isolated payment tests**: they refuse to run unless the backend is a private local copy; this
  workspace is connected to the shared database, so they were correctly refused and remain skipped.

## Applied to the live database — Dec 9 2026, 00:25 UTC (owner approved "Yes, apply it now")

- **Applied:** parts 1, 2, 4, 5, 8, 9 as `drizzle/migrations/0146` (identical to the rehearsed files, comments aside).
  Before/after: every existing record count unchanged (8 orders, 3 offers, 18 giveaways, 14 receipts, 6 cancellation
  requests, 1 tip, 8 spins); the six existing functions the package relies on byte-for-byte unchanged; +6 guard
  functions and +6 triggers only; no browser role can call the guards directly.
- **Applied Dec 9 2026, 00:27-00:36 UTC** (owner chose "Apply now, publish later"): part 3 as `0147`, part 10 as
  `0148`, part 6 as `0149`, part 7 as `0150`, part 11 as `0151`, in that order; each file identical to the rehearsed
  one (comments and blank lines aside). After all eleven: every existing record count unchanged (8 orders, 3 offers,
  18 giveaways, 14 receipts, 6 cancellation requests, 1 tip, 8 spins, 17 profiles); the five new record tables are
  empty; visitors can call only `read_break_wheel`; no browser role can call a guard or internal step; the faulty
  wheel rule is gone; the seven existing functions the package relies on are byte-for-byte unchanged.
- **Public site until it is published:** read from its own files on Dec 9, it does not contain app changes A-D, so
  its Giveaway Draw (winner write) and Break reveal are refused there. Preview has the matching buttons.
- **Still to do after publishing:** Owner authorises redraw approvers in Admin -> Giveaway Redraws; one signed-in
  giveaway (draw, prize order, redraw request, decision), one prize wheel spin and one Break reveal on a private
  test show with test accounts.
- Not exercised on screen: no forged write was attempted against real records.
