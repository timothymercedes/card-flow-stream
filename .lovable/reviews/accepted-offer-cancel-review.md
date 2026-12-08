# Accepted offers: cancel and 30-minute release — change for your approval

**Status: applied Dec 8 2026 (12:24 UTC) with owner approval, as migration 0143. The 30-minute rule stays off.** Rehearsed on a throwaway database: **49 of 49 checks passed**. The full test report is in docs/accepted-offer-checkout-report.md.

## What changes in the live database
1. Offers may end as "cancelled" or "expired" (today: pending, accepted, rejected). No existing offer changes.
2. One new function, `release_accepted_offer`, runnable only by the server.

No table, column, existing record, access rule, fee, commission, tax or shipping rule changes.

## Safeguards
- Only the buyer can cancel; the seller or another member is refused.
- The timed release is refused before the full 30 minutes, inside the database as well as in the app.
- The listing is locked first, the same order used when an offer is accepted and when a payment settles.
- A paid order is never released; a recorded payment the server has not confirmed closed blocks the release.
- A listing that has gone to someone else is never reopened.
- Two releases at the same moment: exactly one takes effect, one notice each.
- Only the three "closed" markers on the listing are cleared; price, description and photos are untouched.
- A failed notice can never undo the release.

## Exact statements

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

## Undo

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
