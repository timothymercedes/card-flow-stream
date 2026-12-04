# Two-user live sale rehearsal script (prepared Dec 4 2026, reviewed and corrected Dec 4 23:30 UTC — NOT yet run end to end)

Purpose: prove, with two real accounts in the preview, that a live sale produces an order, private sale
evidence and a buyer receipt, before the 5-day clip retention job or missing-evidence seller alerts are
considered. Stripe stays in Test Mode, seller sales stay locked (`LIVE_SELLER_SALES_RELEASED` not "true"),
retention and alerts stay OFF for the whole rehearsal.

## Blocker that must be cleared first

Bidding fails in the shared database today: the show-row trigger still names fields that were removed, so
`place_live_bid` errors for every bidder. Steps 6–14 cannot pass until the live-auction change set
(`release-candidates/live-auction-security/APPROVAL_PACKAGE.md`) is approved and applied. Steps 1–5 and 15
can be run now.

## People and devices

| Role | Account | Device |
|---|---|---|
| Seller (S) | a seller account that is not the buyer; staff or beta-approved so the beta screen lets it in | laptop, Chrome or Edge, built-in or USB webcam (NOT OBS for the main run) |
| Buyer (B) | a second, separate account with a saved shipping address and a Stripe **test** card (4242 4242 4242 4242) | phone or second browser profile |
| Staff (O) | owner account | any browser, for the evidence review screen |

Never use one browser profile for two roles. Use the preview address, not pullbidlive.com.

## Before starting (O)

1. Scheduled jobs: confirm no job named for evidence retention exists and missing-evidence alerts are off
   (`live_sale_evidence_config`). Record the values.
2. Note the count of rows in `orders`, `live_sale_evidence`, `live_sale_evidence_orders` and files in the
   private `sale-evidence` storage, so the rehearsal's own rows can be identified afterwards.

## Part A — seller goes live (S)

3. Sign in, open **Sell → Go Live**, choose **Webcam**, title "Rehearsal — do not buy", sale show (not Flex).
   Expected: camera preview appears; no OBS notice is shown for a webcam show.
4. Start the show. Expected: the show page reports Live only after real video frames arrive (not on
   "connecting"). B opens the show link on the second device and sees the video within ~10 seconds.
5. Capture controls visible to S only: camera button, F8 hint, voice phrase setting. B must NOT see them.

## Part B — one auction round with every capture path

6. S adds an item to the queue with 2 real photos, starting bid $1, timer 30 s, and starts the round.
7. B bids $2. Expected: bid accepted, S and B both see B as high bidder, timer shows; S cannot change the
   bidder, the bid or shipping while B holds the round.
8. While the timer runs, S presses **F8** with focus outside any text box. Expected: "photo saved" notice;
   pressing F8 while typing in chat does nothing.
9. S says the saved voice phrase. Expected: a second photo is saved and labelled voice. (Chrome/Edge only —
   record the browser; Safari/Firefox are expected to show "voice not available".)
10. S taps the camera button. Expected: a third photo labelled touch.
11. Let the timer run out without pressing anything in the last 2 seconds. Expected: the automatic backup
    photo and the short sale clip are taken at the close (T-2s), without any seller action.
12. Round closes. Expected: exactly ONE order for B at $2 + shown shipping, awaiting payment. B taps Pay.
    Expected while seller sales are locked: the answer "Real payments are not open yet. No charge was made.",
    the order stays awaiting payment, B is NOT blocked from bidding and gets NO payment-failed notice,
    and there are zero charges in Stripe (live and test). Live-show payments have no Test Mode path today,
    so the charge itself is outside this rehearsal (see "What this rehearsal does not cover").

## Part C — evidence, receipt and privacy

13. O opens **Admin → Sale evidence**, finds the order. Expected: photos from steps 8–11 and one clip, each
    with source label, time, size, a content hash and "verified"; the order shows "evidence complete".
14. B opens **Orders → the order → receipt**. Expected: item photo and clip playable by B. Then, signed in
    as a third account or signed out, open the same photo/clip address copied from B's browser: it must be
    refused. S sees the evidence for their own order; another seller does not.
15. Storage check (O, read-only): files are in the private `sale-evidence` storage, there is no public
    address for them, and each file is linked to exactly one order.

## Part D — second round and negative paths

16. Run a second round where S captures nothing manually. Expected: automatic backup photo + clip only;
    order is NOT flagged missing evidence.
17. Run a third round with no bids. Expected: no order, the round's photos are discarded, round number advances.
18. B double-taps Pay / reloads during payment. Expected: still one order, the same "not open yet" answer each
    time, zero charges, no bidding block.
19. S tries to end the show while B holds an unsettled winning bid (after the chain is applied). Expected:
    refused with "settle the round first"; after the round settles, End show works.
20. S ends the show. Expected: recordings kept, provider input disabled, B sees "show ended", no retention
    deletion happens (retention is OFF).

## Part E — OBS / outside encoder (separate short run)

21. S starts a sale show with OBS. Expected: the notice "Streaming with OBS: no sale photos or clips" and
    the tick box are required before Start, and again before an auction round opens.
22. Sell one $1 item to B. Expected: sale works; order is marked "evidence missing"; B's receipt has no
    photo or clip and says so; no seller alert is sent (alerts OFF).

## Part F — phone

23. Repeat steps 3–12 with S on a phone browser (iPhone Safari and Android Chrome if both are available).
    Record per device: camera start, touch capture, automatic capture, clip saved, clip playable.

## Pass criteria

All of: one order per sold round; zero charges of any kind (sales locked); no buyer blocked or told a payment failed; every webcam/phone order
has verified automatic evidence; manual captures labelled with the right source; buyer can open own
evidence, nobody else can; OBS orders are marked missing and disclosed; nothing was deleted; retention and
alerts stayed OFF. Record any failed step with device, browser, time and order number.

## What this rehearsal does not cover (correction, Dec 4)

- The charge for a live-show win. That code path only uses the real Stripe account and is closed by the
  sales lock, so no test charge can be made from a live show. Proving "one charge per order, no duplicate"
  for live shows needs either a Test Mode path for live-show charges (a payment change that needs its own
  approval) or the later, separately approved release of seller sales. Refund and seller-transfer handling
  is proven separately with fake money (`release-candidates/refund-reversal-first/stripe_test_mode_refund_results.txt`).
- Receipt e-mails: checked in the e-mail log, not in the inbox of a real customer.

## Ready-to-run checklist (do these in order on the day)

1. Auction change set applied with approval (`docs/production-approval-package.md`, section A).
2. Run `scripts/rehearsal/preflight.sql` (read-only). Every line must say READY; it prints the row counts
   to write down for step 2 of "Before starting".
3. Two accounts and devices as in the table above; B has a saved address and a saved test card.
4. Fill in `docs/live-sale-rehearsal-results-template.md` step by step; a step without a recorded result
   counts as not run.

## Known limits to state to the owner with the result

- The server proves the file's bytes, hash, playability and order link; it cannot prove the picture came
  from a physical camera pointed at the real item.
- Voice capture depends on the browser's speech feature (Chrome/Edge).
- Email delivery of receipts is checked separately in the email log.

## After the rehearsal

Rows created: the rehearsal orders, their evidence rows/files and test charges. Leave them in place for the
owner's review; removal of evidence follows the two-approval deletion rule and is not part of this script.
Activation of retention and alerts needs the owner's separate approval after a full pass.
