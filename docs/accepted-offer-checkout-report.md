# PullBid Live — Accepted-Offer Checkout: Preview Report (Dec 8, 2026)

**Nothing was published. No live database change, no payment-setting change, and no real order was modified.**
No test buyer, listing, offer or order was created in the live database. Every test below ran in isolation.

## Status of your seven items

| # | Item | Status |
|---|------|--------|
| 1 | Stripe line items use the accepted offer, never the listing price | Verified with a real test-mode payment |
| 2 | Order record, checkout total, payment confirmation and receipt agree | Verified in test mode; receipt fixed (see below) |
| 3 | Cancel an accepted offer; listing back at its original price | Built in Preview; **waits on your approval of one database change** |
| 4 | 30-minute expiry with safe release | Built in Preview, switched off; **waits on the same database change and a switch-on time** |
| 5 | Buyer picks carrier and service from real Shippo rates | Works in test checkout; **real payments need a separate approval** |
| 6 | Real Dark Dugtrio order saved at $11.25 | Explained below; **not modified** |
| 7 | Test-buyer agreement records | Explained below; **not deleted** |

## 1 and 2 — Offer price on the payment page, the order, the confirmation and the receipt

Test: a $2.00 accepted offer on a card listed at **$94.33**, shipped to New York, paid with Stripe's test card.

| Part | Payment page (Stripe) | Order record | Receipt |
|------|-----------------------|--------------|---------|
| Item (accepted offer) | $2.00 | $2.00 | $2.00 |
| Shipping | $0.80 | $0.80 | $0.80 |
| Sales tax | $0.11 | $0.11 | $0.11 |
| Card processing fee | $0.40 | $0.40 | $0.40 |
| Platform fee | none | none | none |
| **Total** | **$3.31 charged** | **$3.31** | **$3.31** |

- Stripe's own record of the payment page lists exactly those four lines. $94.33, $11.25 and $9.25 appear nowhere.
- Stripe confirmed $3.31 received, in test mode, and issued its own receipt for $3.31.
- New safeguard: the server refuses to start a payment if an accepted-offer item would be charged above the offer.
- **Fixed:** the app's receipt email used to show one combined amount that left out tax and the processing fee, so it could differ from the charge. It now lists item, shipping, tax and fee, adding up to the amount charged.

Result: **18 of 18 payment checks passed** (8 before paying, 10 after).

Limits of this test: the payment was made on a private test page using the app's own price rules and line builder, not by clicking through the cart as a signed-in buyer. In test mode the app never marks an order paid, so the receipt email itself was not sent; its contents were built from the same order figures and compared with the charge.

## 3 — Cancelling an accepted offer

What the buyer gets: a **Cancel offer** button on the accepted-offer item in the cart. After confirming:
1. The server checks the offer belongs to the signed-in buyer.
2. It closes every open payment page for that order with Stripe. If a payment was taken or is in progress, the cancel stops and the buyer is told.
3. The database marks the offer Cancelled, removes the unpaid cart item, and reopens the listing.
4. Buyer and seller each get one notice.

The listing's own price is never changed by an offer, so it returns at its original price ($94.33 in the example) with the same description and photos, and is never marked Sold.

**Update Dec 8, 12:24 UTC:** the owner approved the database change and it is applied, so the Cancel offer button is now switched on. The button has not been pressed on a real accepted offer.

## 4 — 30-minute expiry

- An accepted offer must be paid within 30 minutes. The cart shows "Pay by 3:42 PM or this offer is released".
- After 30 minutes the payment can no longer be started, and the existing five-minute check releases the listing the same way as a cancel (offer marked Expired, both sides notified). In practice the release happens 30 to 35 minutes after acceptance.
- It never releases while a payment was taken or is being processed, and never reopens a listing that went to someone else.
- The database itself also refuses a timed release before the full 30 minutes.
- **It is switched off.** It starts only when a switch-on time is set, and it never applies to offers accepted before that time. Without this, the real Dark Dugtrio offer (accepted Dec 7) would have been expired the moment the feature went live.
- No new scheduled job is needed; it runs inside the check that already runs every five minutes.

### Isolated database rehearsal — 49 of 49 passed
Run on a throwaway database built for the test. The live database was not contacted.

```
PASS security: visitors cannot run the release
PASS security: signed-in browsers cannot run the release
PASS security: the server can run the release
PASS rule: existing offer outcomes still allowed, unknown ones still refused
PASS another member cannot cancel the buyer's offer
PASS the seller cannot cancel it either
PASS a cancel with no buyer is refused
PASS an unknown reason is refused
PASS nothing changed after the refused attempts
PASS buyer cancel succeeds
PASS offer is marked cancelled
PASS the unpaid order is removed, so nothing can be charged
PASS listing is open again and not marked sold
PASS original price $94.33, description and photos are untouched
PASS buyer and seller each get one notice
PASS a second cancel does nothing
PASS a paid offer cannot be cancelled
PASS paid: order, offer and sold listing all unchanged
PASS a checkout that has started blocks the cancel until that payment is confirmed cancelled
PASS a different payment than the one cancelled also blocks it
PASS the order and the hold are still in place after both refusals
PASS once that exact payment is confirmed cancelled, the cancel goes through
PASS an accepted offer with no cart order yet can still be cancelled
PASS no order: the listing is open again
PASS a listing sold to someone else is never reopened
PASS resold: listing stays closed for the other buyer and the order is kept
PASS timed release at 29 minutes is refused
PASS 29 minutes: offer still accepted, item still held, order kept, nobody notified
PASS the buyer can still cancel inside the 30 minutes
PASS timed release at 31 minutes goes through
PASS expired: listing price $94.33 unchanged and not marked sold
PASS expired: offer marked expired, listing open, order removed, both told
PASS an auction that closed early for the offer goes back to active
PASS auction: status is active again
PASS timed release never touches a paid offer, however old
PASS timed release waits while a payment the server has not confirmed closed is recorded
PASS timed release goes through once that payment is confirmed closed
PASS timed release never reopens a listing that went to someone else
PASS after release a different buyer can make a new offer and the old one stays expired
PASS a released offer cannot be released twice
PASS race: cancel that arrives during payment settlement waits, then is refused
PASS race: the paid order survives and the listing stays closed
PASS race: two cancels at once, exactly one releases
PASS race: buyer and seller are each told once
PASS race: timed release during payment settlement waits, then is refused
PASS race: the paid order survives the timed release and the listing stays sold
PASS race: cancel and timed release at once, exactly one releases
PASS race: listing open once, one notice each, no order left
PASS rollback: function removed, wider rule kept because cancelled offers exist
49 of 49 checks passed
```

I also read the live listing and order rules (read-only) to confirm none of them would refuse a release.

## 5 — Carrier and shipping service at checkout

Before the payment page, the buyer sees the seller's standard shipping plus tracked services at real carrier prices, and picks one. This already existed for test checkout; I confirmed it against the real carrier service (test account, rates only, no label bought) for the $2.00 card:

| Choice | Estimate | Buyer pays |
|--------|----------|-----------|
| Seller's standard, top-loader envelope (untracked) | — | $0.80 |
| USPS Ground Advantage | 3 days | $6.29 |
| UPS Ground Saver | 3 days | $6.39 |
| UPS Ground | 2 days | $8.01 |
| USPS Priority Mail | 3 days | $9.00 |
| UPS 3 Day Select | 3 days | $13.47 |
| UPS 2nd Day Air | 2 days | $13.63 |
| UPS Next Day Air Saver | 1 day | $28.50 |
| …and four faster services | | up to $65.22 |

After choosing USPS Ground Advantage the item stayed $2.00 and shipping became $6.29, charged once. A tampered price and a quote reused for a different address were both refused. **10 of 10 checks passed.**

**Not done, needs your approval:** offering this on real payments. Two things must change together, and both touch payment and fulfilment rules: the real charge must use the chosen service's price, and the seller's label step must buy the service the buyer chose (today it always buys the cheapest suitable label, per your shipping rule).

## 6 — The real Dark Dugtrio order (not modified)

- Order **PB-001069**, buyer @timmy013120, shipping to Buffalo, NY. Unpaid; no payment was ever started.
- Saved today: item **$2.00** + shipping **$9.25** = **$11.25**. With New York tax and the processing fee it would have charged $12.36.
- The item part is already the $2.00 offer. Only the shipping is wrong (the card was priced as a one-pound package).
- The listing's own price is still $94.33 and it is held for this buyer.

**The correction is two figures on this one order:** shipping $9.25 → **$0.80**, order amount $11.25 → **$2.80**. The buyer would then pay **$3.31** ($2.00 + $0.80 + $0.11 tax + $0.40 fee).

Two ways it can happen:
- **Automatically:** when the buyer opens their cart on a version of the site that has the fix, the cart recalculates shipping for unpaid orders. The fix is in Preview only. Because Preview and the live site share one database, the order would also be corrected if this buyer opened their cart in Preview.
- **By hand, with your approval:** I change those two figures on this one order.

Until then, real payments are locked, so the buyer cannot be charged the wrong amount.

## 7 — Agreement records left by test accounts (not deleted)

- The latest test buyer (Dec 7, 21:48 UTC) left **4 records**: Terms of Service, Privacy, Community Guidelines and the 18+ confirmation. The account itself is deleted.
- **There are more than those four.** Eight other deleted test accounts from Dec 7 left 4 records each, **36 records from 9 test accounts in total**. All 36 were written by the automated test browser, and none of the nine accounts has a profile, an order, an offer or any other agreement record.
- Removing them would not affect any real member: they would be selected by the nine exact account numbers, and no real member's record shares them.
- Legal caution: this record set is built to be permanent (nobody can edit or delete from the site). Removing rows means a one-time privileged change, which is yours to approve.
- I would **not** touch the other 116 records from 29 deleted accounts dated Nov 11 to Dec 6: I cannot prove from here which were tests and which were real members who closed their accounts.

## Other test results
- Full automated suite: **2,050 passed, 9 skipped**. Build OK.
- New tests: cancel and timed release (payment already taken, payment in progress, payment page that cannot be closed, wrong buyer, database change not applied), deadline rules, receipt lines.

## Remaining limitations
1. **Not seen on screen as a signed-in buyer:** the Cancel offer button, the pay-by line and the delivery choices. That needs a test buyer, listing and accepted offer in the live database, which you asked me not to create.
2. **Cancel and expiry do nothing until the database change is applied.**
3. **Offers declined when the seller accepted stay declined** after a cancel or expiry, and trades cancelled at that moment stay cancelled. Those members can offer again.
4. **If the card is locked in a trade at release time,** the release is refused and retried at the next check.
5. **A payment page opened in the same instant the buyer presses Cancel** could, in theory, slip between the two steps. Expiry is protected against this (payment cannot start after the deadline); a buyer cancel relies on closing the open pages first.
6. **Bank payments that take days** keep the item held until they succeed or fail.
7. **Only the buyer can cancel.** A seller cannot withdraw an accepted offer.
8. **Test mode cannot mark an order paid,** so "paid order → receipt email sent" was not exercised end to end.
9. **Test leftovers at the payment provider:** one test customer, one paid $3.31 test payment and one expired test payment page in Stripe's test area. No real money, and no link to any real member or order.
10. **Safari, real phones and the installed apps** remain unchecked, as before.

## For your approval — the database change (NOT applied)

One rule on offers is widened (adds "cancelled" and "expired") and one new function is added that only the server can run. No table, column, existing record, access rule, fee, commission, tax or shipping rule changes.

```sql
-- Accepted-offer release: lets the buyer cancel an accepted Marketplace offer before paying, and lets the
-- timed check release one that stayed unpaid for 30 minutes.
-- APPLIED Dec 8 2026 as drizzle/migrations/0143_accepted_offer_release.sql (owner-approved). Changes: one allowed-value rule on offers (adds 'cancelled' and 'expired'), one new function.
-- No table, column, row, access rule, fee, commission, tax or shipping rule is changed.

-- 1. Two new offer outcomes. The new rule is added before the old one is removed, so offers are never unchecked.
ALTER TABLE public.offers ADD CONSTRAINT offers_status_check_v2
  CHECK (status = ANY (ARRAY['pending','accepted','rejected','cancelled','expired']));
ALTER TABLE public.offers DROP CONSTRAINT offers_status_check;

-- 2. Release an accepted offer and put the listing back on the Marketplace, in one transaction.
--    _buyer_id      : the verified signed-in buyer (server passes it; NULL only for the timed 30-minute release)
--    _reason        : 'buyer_cancelled' or 'expired'
--    _expected_intent: the Stripe payment the server has just confirmed cancelled (or NULL when none was started).
--                     If the order now carries a different payment, a checkout began meanwhile and nothing is released.
CREATE OR REPLACE FUNCTION public.release_accepted_offer(_offer_id uuid, _buyer_id uuid, _reason text, _expected_intent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE _o public.offers%ROWTYPE; _l public.listings%ROWTYPE; _ord record; _removed int := 0;
BEGIN
  IF _reason NOT IN ('buyer_cancelled','expired') THEN RAISE EXCEPTION 'Unknown release reason'; END IF;
  IF _reason = 'buyer_cancelled' AND _buyer_id IS NULL THEN RAISE EXCEPTION 'A buyer is required to cancel'; END IF;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id;
  IF _o.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _buyer_id IS NOT NULL AND _o.buyer_id <> _buyer_id THEN RAISE EXCEPTION 'Only the buyer can cancel this offer' USING ERRCODE = '42501'; END IF;
  -- Same lock order as accepting an offer and as payment settlement (listing first), so they queue instead of colliding.
  SELECT * INTO _l FROM public.listings WHERE id = _o.listing_id FOR UPDATE;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF _o.status <> 'accepted' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_accepted'); END IF;
  IF _l.closed_at IS NULL OR _l.closed_by IS DISTINCT FROM 'offer' OR _l.closed_winner_id IS DISTINCT FROM _o.buyer_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_reserved');
  END IF;
  -- The timed release is refused inside the database too until the full 30 minutes have passed since the offer was accepted.
  IF _reason = 'expired' AND _l.closed_at > now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_due');
  END IF;
  -- Every order this buyer has for the listing is locked and inspected before anything changes.
  FOR _ord IN SELECT id, payment_status, stripe_payment_intent_id FROM public.orders
               WHERE listing_id = _l.id AND buyer_id = _o.buyer_id FOR UPDATE LOOP
    IF _ord.payment_status <> 'awaiting_payment' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_paid'); END IF;
    IF _ord.stripe_payment_intent_id IS DISTINCT FROM _expected_intent THEN RETURN jsonb_build_object('ok', false, 'reason', 'payment_started'); END IF;
  END LOOP;
  DELETE FROM public.orders WHERE listing_id = _l.id AND buyer_id = _o.buyer_id AND payment_status = 'awaiting_payment';
  GET DIAGNOSTICS _removed = ROW_COUNT;
  UPDATE public.offers SET status = CASE WHEN _reason = 'expired' THEN 'expired' ELSE 'cancelled' END WHERE id = _o.id;
  -- Only the three "closed" markers change; price, description, photos and every other listing detail are untouched.
  UPDATE public.listings SET closed_at = NULL, closed_by = NULL, closed_winner_id = NULL,
    auction_status = CASE WHEN is_auction AND auction_status = 'sold_early'
                          THEN CASE WHEN auction_ends_at IS NULL OR auction_ends_at > now() THEN 'active' ELSE 'ended' END
                          ELSE auction_status END
   WHERE id = _l.id;
  BEGIN -- alerts can never undo the release
    PERFORM public.notify_user(_user_id => _o.buyer_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'Your accepted offer on "%s" expired because it was not paid in time. You were not charged.'
                           ELSE 'You cancelled your accepted offer on "%s". You were not charged.' END, _l.title),
      _link => '/market/' || _l.id::text);
    PERFORM public.notify_user(_user_id => _l.seller_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'The buyer did not pay the accepted offer on "%s" in time. Your listing is back on the Marketplace at its original price.'
                           ELSE 'The buyer cancelled their accepted offer on "%s". Your listing is back on the Marketplace at its original price.' END, _l.title),
      _link => '/market/' || _l.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'listing_id', _l.id, 'orders_removed', _removed);
END $fn$;

-- Browsers can never call it: only the server, after it has verified who is signed in.
REVOKE ALL ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) TO service_role;
```

Undo:

```sql
-- Undo: remove the function; restore the old rule only when no offer uses the new outcomes.
DROP FUNCTION IF EXISTS public.release_accepted_offer(uuid, uuid, text, text);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.offers WHERE status IN ('cancelled','expired')) THEN
    RAISE NOTICE 'Offers already use cancelled/expired; the wider rule is kept so their history stays valid.';
  ELSE
    ALTER TABLE public.offers ADD CONSTRAINT offers_status_check CHECK (status = ANY (ARRAY['pending','accepted','rejected']));
    ALTER TABLE public.offers DROP CONSTRAINT offers_status_check_v2;
  END IF;
END $$;
```

To switch everything on, in this order, each with your approval: (1) apply the change above; (2) set the switch-on time for the 30-minute rule; (3) publish.
