-- REVIEW CANDIDATE ONLY. Owner decisions Dec 25 2026.
-- Marketplace and Vault: the sender chooses 1, 2, 6, 12 or 24 hours and every counteroffer starts fresh.
-- Accepted Marketplace and Vault offers: 3 hours to pay. Unpaid live-auction wins: 3 hours after the show ends.
-- Additive overloads keep older screens working; no row, table, policy, fee, tax or payment setting changes.
-- Rehearse with run.sh. Do not apply to the shared live database without separate Owner approval.

CREATE OR REPLACE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric, _hours integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; started timestamptz; deadline timestamptz; used integer; mins integer;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF _hours IS NULL OR _hours NOT IN (1, 2, 6, 12, 24) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_duration'); END IF;
  -- Listing first, then the offer: the same order as accepting, buying and releasing, so they queue.
  SELECT x.id, x.closed_at, x.accepts_offers, x.channel INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id <> me THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF o.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_units_free(o.listing_id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  IF _amount IS NULL OR round(_amount, 2) <= o.amount OR _amount > 1000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
  -- Every counteroffer starts a fresh window with the length its sender chose.
  deadline := now() + make_interval(hours => _hours);
  used := (SELECT count(*) FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = o.id AND h.event = 'buyer_countered');
  mins := _hours * 60;
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = deadline WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '. You have ' || mins || CASE WHEN mins = 1 THEN ' minute' ELSE ' minutes' END || ' left to agree. Accepting it holds the item for you and starts your payment window.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered', 'expires_at', deadline, 'counters_left', greatest(0, 3 - used));
END $$;

CREATE OR REPLACE FUNCTION public.buyer_counter_listing_offer(_offer_id uuid, _amount numeric, _hours integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; amt numeric; used integer; mins integer;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF _hours IS NULL OR _hours NOT IN (1, 2, 6, 12, 24) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_duration'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.offers x WHERE x.id = _offer_id AND x.buyer_id = me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  -- Listing first, then the offer: the same order as accepting, buying and releasing, so they queue.
  SELECT x.id, x.closed_at, x.title, x.seller_id INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF o.status <> 'countered' OR o.counter_amount IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_has_live_bid(o.listing_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bidding_started'); END IF;
  IF public.listing_units_free(o.listing_id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  -- Three buyer counteroffers per negotiation, counted from the permanent history. The original offer is not one of them.
  used := (SELECT count(*) FROM public.offer_history h WHERE h.offer_kind = 'listing' AND h.offer_id = o.id AND h.event = 'buyer_countered');
  IF used >= 3 THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_counters_left', 'counter_amount', o.counter_amount); END IF;
  amt := round(_amount, 2);
  -- A counter must move toward agreement: above the buyer's own last offer, below the seller's price.
  IF amt IS NULL OR amt <= o.amount OR amt >= o.counter_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'counter_out_of_range', 'amount', o.amount, 'counter_amount', o.counter_amount);
  END IF;
  mins := _hours * 60;
  -- The buyer's new price supersedes both earlier prices; it is the seller's turn again and nothing is held.
  -- Every counteroffer starts a fresh window with the length its sender chose.
  UPDATE public.offers SET status = 'pending', amount = amt, counter_amount = NULL, buyer_agreed_at = NULL, expires_at = now() + make_interval(hours => _hours) WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids',
    _body => format('The buyer answered your counteroffer on "%s" with a new offer of $%s. %s left to agree.', left(l.title, 80), to_char(amt, 'FM999999990.00'),
                    mins || CASE WHEN mins = 1 THEN ' minute' ELSE ' minutes' END),
    _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'pending', 'amount', amt, 'expires_at', now() + make_interval(hours => _hours), 'counters_left', 2 - used);
END $$;

CREATE OR REPLACE FUNCTION public.buyer_answer_listing_counter(_offer_id uuid, _agree boolean, _expected_amount numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l public.listings;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.offers x WHERE x.id = _offer_id AND x.buyer_id = me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  SELECT * INTO l FROM public.listings WHERE id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF o.status <> 'countered' OR o.counter_amount IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.offers SET status = 'expired' WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF NOT _agree THEN
    UPDATE public.offers SET status = 'rejected' WHERE id = o.id;
    BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => 'The buyer declined your counteroffer.', _link => '/store');
    EXCEPTION WHEN OTHERS THEN NULL; END;
    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;
  IF _expected_amount IS NULL OR round(_expected_amount, 2) <> o.counter_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'amount_changed', 'counter_amount', o.counter_amount);
  END IF;
  IF l.id IS NULL OR l.closed_at IS NOT NULL OR l.channel <> 'marketplace' THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_units_free(l.id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  IF public.is_user_suspended(o.seller_id) OR public.is_user_suspended(me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_allowed'); END IF;
  -- Hold: the same three markers and auction change that accepting an offer writes, so payment, the buyer's
  -- cancellation and the 3-hour release treat it exactly like any accepted offer.
  UPDATE public.offers SET status = 'accepted', amount = o.counter_amount, counter_amount = NULL, buyer_agreed_at = now() WHERE id = o.id;
  UPDATE public.listings SET closed_at = now(), closed_by = 'offer', closed_winner_id = o.buyer_id,
    auction_status = CASE WHEN is_auction AND auction_status = 'active' THEN 'sold_early' ELSE auction_status END
   WHERE id = l.id;
  BEGIN PERFORM public.notify_user(_user_id => o.seller_id, _type => 'offer', _category => 'bids', _body => format('The buyer accepted your counteroffer of $%s on "%s". The item is held for them while they pay.', to_char(o.counter_amount, 'FM999999990.00'), left(l.title, 80)), _link => '/store');
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'accepted', 'amount', o.counter_amount, 'pay_by', now() + interval '3 hours');
END $$;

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
  -- The timed release is refused inside the database too until the full 3 hours have passed since the offer was accepted.
  IF _reason = 'expired' AND _l.closed_at > now() - interval '3 hours' THEN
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

CREATE OR REPLACE FUNCTION public.respond_vault_offer(_offer_id uuid, _action text, _amount_cents bigint, _hours integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.vault_offers; is_owner boolean; bad text[]; final_cents bigint; r record;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vault_offers x WHERE x.id = _offer_id AND me IN (x.owner_id, x.buyer_id)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  -- Locks are always taken in the same order (the items first, in a fixed order, then the offer), so two answers
  -- arriving together wait for each other instead of blocking each other forever.
  PERFORM 1 FROM public.vault_cards v WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = _offer_id) ORDER BY v.id FOR UPDATE;
  SELECT * INTO o FROM public.vault_offers WHERE id = _offer_id FOR UPDATE;
  is_owner := me = o.owner_id;
  IF o.status NOT IN ('pending', 'countered') THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed', 'status', o.status); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.vault_offers SET status = 'expired', updated_at = now() WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF _action = 'decline' AND is_owner THEN
    UPDATE public.vault_offers SET status = 'declined', updated_at = now() WHERE id = o.id;
    PERFORM public.vault_offer_notify(o.buyer_id, 'Your Vault offer was declined.', '/orders');
    RETURN jsonb_build_object('ok', true, 'status', 'declined');
  ELSIF _action IN ('cancel', 'decline') AND NOT is_owner THEN
    UPDATE public.vault_offers SET status = 'cancelled', updated_at = now() WHERE id = o.id;
    PERFORM public.vault_offer_notify(o.owner_id, 'A buyer withdrew their Vault offer.', '/vault');
    RETURN jsonb_build_object('ok', true, 'status', 'cancelled');
  ELSIF _action = 'counter' THEN
    IF _hours IS NOT NULL AND _hours NOT IN (1, 2, 6, 12, 24) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_duration'); END IF;
    IF (o.turn = 'owner') <> is_owner THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_your_turn'); END IF;
    IF _amount_cents IS NULL OR _amount_cents <= 0 OR _amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_amount'); END IF;
    IF is_owner THEN
      IF _amount_cents <= o.amount_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
      UPDATE public.vault_offers SET counter_cents = _amount_cents, status = 'countered', turn = 'buyer', expires_at = now() + make_interval(hours => coalesce(_hours, o.window_hours)), updated_at = now() WHERE id = o.id;
      PERFORM public.vault_offer_notify(o.buyer_id, 'The owner sent a counteroffer of $' || to_char(_amount_cents / 100.0, 'FM999999990.00') || ' on your Vault offer. It expires in ' || coalesce(_hours, o.window_hours) || CASE WHEN coalesce(_hours, o.window_hours) = 1 THEN ' hour.' ELSE ' hours.' END || ' Accepting it holds the items for you and starts your payment window.', '/orders');
    ELSE
      IF _amount_cents <= o.amount_cents OR (o.counter_cents IS NOT NULL AND _amount_cents >= o.counter_cents) THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_out_of_range'); END IF;
      UPDATE public.vault_offers SET amount_cents = _amount_cents, counter_cents = NULL, status = 'countered', turn = 'owner', expires_at = now() + make_interval(hours => coalesce(_hours, o.window_hours)), updated_at = now() WHERE id = o.id;
      PERFORM public.vault_offer_notify(o.owner_id, 'The buyer answered your counteroffer with a new offer of $' || to_char(_amount_cents / 100.0, 'FM999999990.00') || '. It expires in ' || coalesce(_hours, o.window_hours) || CASE WHEN coalesce(_hours, o.window_hours) = 1 THEN ' hour.' ELSE ' hours.' END, '/vault');
    END IF;
    RETURN jsonb_build_object('ok', true, 'status', 'countered');
  ELSIF _action = 'accept' THEN
    IF (o.turn = 'owner') <> is_owner THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_your_turn'); END IF;
    IF NOT is_owner AND o.counter_cents IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'nothing_to_accept'); END IF;
    final_cents := CASE WHEN is_owner THEN o.amount_cents ELSE o.counter_cents END;
    -- Every included item is already locked; check them all: all are reserved together or none is.
    SELECT array_agg(i.card_name ORDER BY i.card_name) INTO bad FROM public.vault_offer_items i
      LEFT JOIN public.vault_cards v ON v.id = i.card_id
     WHERE i.offer_id = o.id AND (v.id IS NULL OR v.user_id <> o.owner_id OR NOT public.vault_offer_card_ok(v, o.buyer_id, o.kind = 'whole'));
    IF bad IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'items_changed', 'unavailable', to_jsonb(bad)); END IF;
    UPDATE public.vault_cards v SET reserved_offer_id = o.id WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = o.id);
    UPDATE public.vault_offers SET status = 'accepted', amount_cents = final_cents, counter_cents = NULL, accepted_at = now(), payment_due_at = now() + interval '3 hours', updated_at = now() WHERE id = o.id;
    FOR r IN UPDATE public.vault_offers x SET status = 'declined', updated_at = now()
              WHERE x.id <> o.id AND x.status IN ('pending', 'countered')
                AND EXISTS (SELECT 1 FROM public.vault_offer_items a JOIN public.vault_offer_items b ON b.card_id = a.card_id WHERE a.offer_id = x.id AND b.offer_id = o.id)
              RETURNING x.buyer_id LOOP
      PERFORM public.vault_offer_notify(r.buyer_id, 'A Vault item in your offer is no longer available, so your offer was closed.', '/orders');
    END LOOP;
    PERFORM public.vault_offer_notify(CASE WHEN is_owner THEN o.buyer_id ELSE o.owner_id END, 'A Vault offer was accepted. The items are now held.', CASE WHEN is_owner THEN '/orders' ELSE '/vault' END);
    RETURN jsonb_build_object('ok', true, 'status', 'accepted', 'amount_cents', final_cents, 'pay_by', now() + interval '3 hours');
  END IF;
  RETURN jsonb_build_object('ok', false, 'reason', 'unknown_action');
END $$;

create or replace function public.expire_unpaid_live_win(_order_id uuid, _provider_clear boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders%rowtype; _ended timestamptz; _queue uuid; _strike jsonb; _title text;
begin
  -- The caller must first have confirmed with the card processor that nothing was paid and nothing is processing.
  if _provider_clear is not true then return jsonb_build_object('ok', false, 'why', 'provider_unconfirmed'); end if;
  select * into o from public.orders where id = _order_id for update;
  if not found then return jsonb_build_object('ok', false, 'why', 'not_found'); end if;
  if o.stream_id is null then return jsonb_build_object('ok', false, 'why', 'not_a_live_win'); end if;
  if o.paid_at is not null or o.payment_status not in ('awaiting_payment', 'failed') or o.status in ('cancelled', 'canceled', 'refunded') then
    return jsonb_build_object('ok', false, 'why', 'not_unpaid');
  end if;
  select ended_at into _ended from public.live_streams where id = o.stream_id;
  if _ended is null or now() < _ended + interval '3 hours' then return jsonb_build_object('ok', false, 'why', 'window_open'); end if;
  if o.payment_attempt_at is not null and o.payment_attempt_at > now() - interval '35 minutes' then
    return jsonb_build_object('ok', false, 'why', 'payment_in_progress');
  end if;

  -- The queued item, found the way a live sale links it: the reservation for this order, else this buyer's won
  -- round of the same item. It is looked up before the order closes, because closing the order already releases
  -- a Buy Now reservation through the existing order rules. A sold row is never touched.
  select q.id into _queue from public.auction_queue q
   where q.stream_id = o.stream_id and q.host_id = o.seller_id and q.sold_to is null and q.order_id is null and q.status is distinct from 'sold'
     and (q.reserved_order_id = o.id or (q.winner_id = o.buyer_id and q.title = o.title))
   order by (q.reserved_order_id = o.id) desc nulls last, q.finished_at desc nulls last limit 1 for update;

  update public.orders set status = 'cancelled', payment_status = 'cancelled', cancel_reason = 'unpaid_win_expired' where id = o.id;

  if _queue is not null then
    -- A won round goes back to "queued" with no winner; a reservation is simply released and keeps its place.
    update public.auction_queue set status = case when winner_id is not null then 'queued' else status end,
      winner_id = null, winning_bid = null, started_at = case when winner_id is not null then null else started_at end,
      finished_at = case when winner_id is not null then null else finished_at end,
      reserved_by = null, reserved_order_id = null, reserved_until = null where id = _queue;
  end if;

  _strike := public.record_unpaid_auction_win(o.buyer_id);
  _title := left(coalesce(nullif(o.title, ''), 'auction win'), 80);
  -- The buyer is told once, in plain words. The two general cancellation notices are skipped for this reason
  -- (see below), so there is no second notice and nothing says the host cancelled.
  begin
    insert into public.notifications (user_id, type, body, link)
    values (o.buyer_id, 'warning', 'Your win "' || _title || '" was not paid within 3 hours after the show ended, so it expired. Nothing was charged.', '/orders?tab=cancelled');
  exception when others then null;
  end;
  begin
    insert into public.notifications (user_id, sender_id, type, body, link)
    values (o.seller_id, o.seller_id, 'order',
      '"' || _title || '" was not paid within 3 hours after your show ended, so the win expired. It was never a sale.'
        || case when _queue is not null then ' The item is back in your queue.' else '' end, '/store?section=orders');
  exception when others then null; -- a notice never blocks the recovery
  end;
  return jsonb_build_object('ok', true, 'item_returned', _queue is not null, 'strike', _strike);
end $$;

CREATE OR REPLACE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Compatibility for an older screen: a counter without a chosen length gets 24 hours, never the retired 30 minutes.
  RETURN public.seller_counter_listing_offer(_offer_id, _amount, 24);
END $$;

CREATE OR REPLACE FUNCTION public.buyer_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RETURN public.buyer_counter_listing_offer(_offer_id, _amount, 24);
END $$;

CREATE OR REPLACE FUNCTION public.respond_vault_offer(_offer_id uuid, _action text, _amount_cents bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Older screens keep the Vault offer's saved length; new screens pass it explicitly.
  RETURN public.respond_vault_offer(_offer_id, _action, _amount_cents, NULL);
END $$;


REVOKE ALL ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_counter_listing_offer(uuid, numeric, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.respond_vault_offer(uuid, text, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_vault_offer(uuid, text, bigint, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.expire_unpaid_live_win(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seller_counter_listing_offer(uuid, numeric, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_counter_listing_offer(uuid, numeric, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_answer_listing_counter(uuid, boolean, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.respond_vault_offer(uuid, text, bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.respond_vault_offer(uuid, text, bigint, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_live_win(uuid, boolean) TO service_role;
