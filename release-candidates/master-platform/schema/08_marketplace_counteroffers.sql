-- REVIEW CANDIDATE ONLY. Counteroffers on Marketplace listing offers (item 14).
-- Follows the existing live-show offer rule: each counter restarts a 24-hour window. A buyer who agrees to a
-- counter only records the new amount; the seller still confirms with the existing accept function, so the one
-- place that closes and holds a listing is not copied or changed.
ALTER TABLE public.offers ADD COLUMN counter_amount numeric CHECK (counter_amount IS NULL OR counter_amount > 0);
ALTER TABLE public.offers ADD COLUMN buyer_agreed_at timestamptz;
ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check_v2;
ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check;
ALTER TABLE public.offers ADD CONSTRAINT offers_status_check_v3 CHECK (status = ANY (ARRAY['pending', 'accepted', 'rejected', 'cancelled', 'expired', 'countered']));

CREATE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  SELECT x.id, x.closed_at INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id <> me THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF o.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at IS NOT NULL AND o.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF _amount IS NULL OR round(_amount, 2) <= o.amount OR _amount > 1000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = now() + interval '24 hours' WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered');
END $$;

CREATE FUNCTION public.buyer_answer_listing_counter(_offer_id uuid, _agree boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id <> me THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF o.status <> 'countered' OR o.counter_amount IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at IS NOT NULL AND o.expires_at <= now() THEN
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF _agree THEN
    -- The offer now stands at the counter amount and waits for the seller to confirm (which holds the item).
    UPDATE public.offers SET status = 'pending', amount = o.counter_amount, counter_amount = NULL, buyer_agreed_at = now(), expires_at = now() + interval '24 hours' WHERE id = o.id;
  ELSE
    UPDATE public.offers SET status = 'rejected' WHERE id = o.id;
  END IF;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => CASE WHEN _agree THEN 'The buyer agreed to your counteroffer. Confirm it in Seller Hub to hold the item for them.' ELSE 'The buyer declined your counteroffer.' END, _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', CASE WHEN _agree THEN 'pending' ELSE 'rejected' END);
END $$;
REVOKE ALL ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean) TO authenticated, service_role;
