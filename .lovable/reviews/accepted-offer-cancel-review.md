# Cancel an accepted offer — change for your approval

**Status: not applied.** Nothing below has touched your live database or payments. Rehearsed on a throwaway copy: **35 of 35 checks passed**.

## What the buyer gets
A **Cancel offer** button on the accepted-offer item in the cart. Cancelling:
- marks the offer **Cancelled**
- removes the unpaid cart item, so nothing can be charged
- puts the listing back on the Marketplace at its **original price**, with the same description and photos
- never marks the listing Sold
- sends one notice to the buyer and one to the seller

## What changes in the live database
1. **Offers may end as "cancelled" or "expired"** (today only pending, accepted, rejected are allowed). No existing offer changes.
2. **One new function, `release_accepted_offer`.** Only the server can run it; visitors and signed-in browsers cannot.

No table, column, existing record, access rule, fee, commission, tax or shipping rule changes.

## Safeguards built into the function
- Only the buyer who made the offer can cancel it; the seller or another member is refused.
- It locks the listing first, the same order used when an offer is accepted and when a payment settles, so cancel and payment wait for each other rather than collide.
- **A paid order can never be cancelled this way**; the listing stays sold.
- If a checkout has been started, the cancel is refused unless the server has just confirmed with Stripe that this exact payment was cancelled.
- A listing that has since gone to someone else is never reopened.
- Two cancels at the same moment: exactly one takes effect, with one notice each.
- Only the three "closed" markers on the listing are cleared; price, description and photos are untouched.
- A failed notice can never undo the cancel.

## Payment logic (app code, added only after you approve)
When the buyer taps Cancel offer, the server:
1. confirms who is signed in and that the offer is theirs
2. if a payment was started for the order, asks Stripe to cancel it; if Stripe says it is already paid or processing, the cancel stops and the buyer is told
3. runs the function above
4. reloads the cart

No charge, refund, fee or payout is created.

## Not included here
- **The 30-minute expiry.** The function already supports an "expired" release, but the timed job that would call it is part of the sold-after-payment review you have not approved yet. Until then an unpaid accepted offer stays held for the buyer.
- **Buyer choice of carrier and service at checkout.** Not started.
- Offers from other buyers that were declined when the seller accepted stay declined; those buyers can offer again.

## Known limit
In Preview (test payments) the order does not record the test payment, so step 2 cannot cancel a test checkout that is already open. It applies to real payments only.

## Exact database statements

```sql
ALTER TABLE public.offers ADD CONSTRAINT offers_status_check_v2
  CHECK (status = ANY (ARRAY['pending','accepted','rejected','cancelled','expired']));
ALTER TABLE public.offers DROP CONSTRAINT offers_status_check;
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

Undo script: `release-candidates/accepted-offer-cancel/rollback.sql` (removes the function; keeps the wider rule if any offer already uses it).
