-- Unpaid live wins: one database-owned recovery step (Owner's 30-minute rule, Dec 19 2026).
-- PREPARED AND REHEARSED ONLY. Not applied to the shared database; waits for the Owner's release review.
-- Additive: two nullable columns, two new service-only functions, and one counting change in an existing function.
alter table public.orders add column if not exists cancel_reason text;
alter table public.orders add column if not exists payment_attempt_at timestamptz;
comment on column public.orders.cancel_reason is 'Why the order was closed without a sale, for example unpaid_win_expired.';
comment on column public.orders.payment_attempt_at is 'When a card charge was last started for this order. An unpaid win is never expired while a charge may be running.';

-- A charge claims the order before it reaches the card processor. False means the order is already closed, so
-- the charge must not start. The expiry step below waits for this row and then sees the claim.
create or replace function public.claim_live_win_payment(_order_id uuid, _buyer_id uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare claimed boolean;
begin
  update public.orders set payment_attempt_at = now()
   where id = _order_id and buyer_id = _buyer_id
     and status not in ('cancelled', 'canceled', 'refunded') and payment_status not in ('cancelled', 'refunded')
  returning true into claimed;
  return coalesce(claimed, false);
end $$;

-- Closes one unpaid live win, in one transaction: the order, the queued item, the nonpayment strike and the
-- notices succeed or fail together. The buyer and the seller are each told once.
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
  if _ended is null or now() < _ended + interval '30 minutes' then return jsonb_build_object('ok', false, 'why', 'window_open'); end if;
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
    values (o.buyer_id, 'warning', 'Your win "' || _title || '" was not paid within 30 minutes after the show ended, so it expired. Nothing was charged.', '/orders?tab=cancelled');
  exception when others then null;
  end;
  begin
    insert into public.notifications (user_id, sender_id, type, body, link)
    values (o.seller_id, o.seller_id, 'order',
      '"' || _title || '" was not paid within 30 minutes after your show ended, so the win expired. It was never a sale.'
        || case when _queue is not null then ' The item is back in your queue.' else '' end, '/store?section=orders');
  exception when others then null; -- a notice never blocks the recovery
  end;
  return jsonb_build_object('ok', true, 'item_returned', _queue is not null, 'strike', _strike);
end $$;

revoke all on function public.claim_live_win_payment(uuid, uuid) from public, anon, authenticated;
revoke all on function public.expire_unpaid_live_win(uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_live_win_payment(uuid, uuid) to service_role;
grant execute on function public.expire_unpaid_live_win(uuid, boolean) to service_role;

-- The nonpayment restriction counted only orders left as "failed". An expired win is closed as cancelled, so it
-- is counted by its reason instead; nothing else in this function changes.
CREATE OR REPLACE FUNCTION public.record_unpaid_auction_win(_buyer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _strikes int; _distinct_streams int; _restricted boolean := false;
BEGIN
  IF _buyer_id IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE public.profiles SET unpaid_strikes=COALESCE(unpaid_strikes,0)+1 WHERE id=_buyer_id RETURNING unpaid_strikes INTO _strikes;
  SELECT COUNT(DISTINCT stream_id) INTO _distinct_streams FROM public.orders
   WHERE buyer_id=_buyer_id AND stream_id IS NOT NULL AND (payment_status='failed' OR cancel_reason='unpaid_win_expired');
  IF _strikes >= 10 AND _distinct_streams >= 10 THEN
    UPDATE public.profiles SET bid_restricted_until = now() + interval '30 days',
      bid_restricted_reason = 'Auto: 10+ unpaid auction wins across 10+ streams'
     WHERE id=_buyer_id AND (bid_restricted_until IS NULL OR bid_restricted_until < now() + interval '30 days');
    INSERT INTO public.buyer_review_queue (buyer_id, reason, unpaid_strikes) VALUES (_buyer_id, 'auto_unpaid_threshold', _strikes);
    BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_buyer_id, _buyer_id, 'warning',
      '⛔ Your account is on hold due to repeated unpaid auction wins. Resolve outstanding orders or contact support.', '/orders');
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
    _restricted := true;
  END IF;
  RETURN jsonb_build_object('ok', true, 'strikes', _strikes, 'distinct_streams', _distinct_streams, 'restricted', _restricted);
END $function$;

-- The two general cancellation notices stay exactly as they are for every other cancellation. For an expired win
-- they are skipped, because the recovery step above already told the buyer once and the host did not cancel.
CREATE OR REPLACE FUNCTION public.notify_order_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'shipped' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_shipped', 'orders',
        'Your order "' || NEW.title || '" shipped' ||
          CASE WHEN NEW.tracking_number IS NOT NULL THEN ' — tracking ' || NEW.tracking_number ELSE '' END,
        '/orders');
    ELSIF NEW.status = 'delivered' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_delivered', 'orders',
        'Your order "' || NEW.title || '" was delivered', '/orders');
    ELSIF NEW.status = 'cancelled' AND NEW.cancel_reason IS DISTINCT FROM 'unpaid_win_expired' THEN
      PERFORM public.notify_user(NEW.buyer_id, 'order_cancelled', 'orders',
        'Your order "' || NEW.title || '" was cancelled', '/orders');
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.auto_unblock_on_order_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_now_cancelled boolean;
  v_was_cancelled boolean;
  v_remaining_unpaid int;
BEGIN
  -- Treat as "cancelled" if status is cancelled OR payment_status is cancelled/refunded.
  v_now_cancelled := (NEW.status IN ('cancelled','canceled','refunded'))
                  OR (NEW.payment_status IN ('cancelled','canceled','refunded'));
  v_was_cancelled := (OLD.status IN ('cancelled','canceled','refunded'))
                  OR (OLD.payment_status IN ('cancelled','canceled','refunded'));

  IF v_now_cancelled AND NOT v_was_cancelled AND NEW.stream_id IS NOT NULL THEN
    -- Count remaining unpaid/failed orders for this buyer in this stream.
    SELECT COUNT(*) INTO v_remaining_unpaid
    FROM public.orders
    WHERE stream_id = NEW.stream_id
      AND buyer_id = NEW.buyer_id
      AND id <> NEW.id
      AND payment_status IN ('failed','chargeback','awaiting_payment','processing','pending');

    IF v_remaining_unpaid = 0 THEN
      DELETE FROM public.live_bid_blocks
      WHERE stream_id = NEW.stream_id
        AND user_id = NEW.buyer_id;

      -- Notify the buyer that they can resume bidding (not for an expired win: the host did not cancel it).
      IF NEW.cancel_reason IS DISTINCT FROM 'unpaid_win_expired' THEN
      INSERT INTO public.notifications (user_id, type, body, link)
      VALUES (
        NEW.buyer_id,
        'payment',
        'Your unpaid order was cancelled by the host. You can place bids again.',
        '/live/' || NEW.stream_id::text
      );
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
