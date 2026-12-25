-- Live-win portion of schema.sql, used by the isolated live-win rehearsal.
create or replace function public.expire_unpaid_live_win(_order_id uuid, _provider_clear boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders%rowtype; _stream uuid; _matches integer; _ended timestamptz; _queue uuid; _strike jsonb; _title text;
begin
  -- The caller must first have confirmed with the card processor that nothing was paid and nothing is processing.
  if _provider_clear is not true then return jsonb_build_object('ok', false, 'why', 'provider_unconfirmed'); end if;
  select stream_id into _stream from public.orders where id = _order_id;
  -- Both claim and expiry lock show first, then order. End Live's update takes this same show lock.
  if _stream is not null then perform 1 from public.live_streams where id = _stream for update; end if;
  select * into o from public.orders where id = _order_id for update;
  if not found then return jsonb_build_object('ok', false, 'why', 'not_found'); end if;
  if o.stream_id is null then return jsonb_build_object('ok', false, 'why', 'not_a_live_win'); end if;
  if o.paid_at is not null or o.payment_status not in ('awaiting_payment', 'failed') or o.status in ('cancelled', 'canceled', 'refunded') then
    return jsonb_build_object('ok', false, 'why', 'not_unpaid');
  end if;
  select ended_at into _ended from public.live_streams where id = o.stream_id;
  if _ended is null or now() < _ended then return jsonb_build_object('ok', false, 'why', 'window_open'); end if;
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

  -- Repeated same-title wins must never return somebody else's item. Require an exact reservation or a unique match.
  if _queue is not null and not exists(select 1 from public.auction_queue where id = _queue and reserved_order_id = o.id) then
    select count(*) into _matches from public.auction_queue q where q.stream_id = o.stream_id and q.host_id = o.seller_id and q.sold_to is null and q.order_id is null and q.status is distinct from 'sold' and q.winner_id = o.buyer_id and q.title = o.title;
    if _matches <> 1 or (select count(*) from public.orders x where x.stream_id = o.stream_id and x.buyer_id = o.buyer_id and x.title = o.title and x.id <> o.id and x.status not in ('cancelled','canceled','refunded')) > 0 then
      return jsonb_build_object('ok',false,'why','inventory_ambiguous');
    end if;
  end if;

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
    values (o.buyer_id, 'warning', 'Your win "' || _title || '" was not paid before the show officially ended, so it expired. The payment provider confirmed no payment was taken.', '/orders?tab=cancelled');
  exception when others then null;
  end;
  begin
    insert into public.notifications (user_id, sender_id, type, body, link)
    values (o.seller_id, o.seller_id, 'order',
      '"' || _title || '" was not paid before your show officially ended, so the win expired. It was never a sale.'
        || case when _queue is not null then ' The item is back in your queue.' else '' end, '/store?section=orders');
  exception when others then null; -- a notice never blocks the recovery
  end;
  return jsonb_build_object('ok', true, 'item_returned', _queue is not null, 'strike', _strike);
end $$;

REVOKE ALL ON FUNCTION public.expire_unpaid_live_win(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_live_win(uuid, boolean) TO service_role;

-- Versioned service-only guard: no new payment attempt after official End Live.
create or replace function public.claim_live_win_payment_v2(_order_id uuid, _buyer_id uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare _stream uuid; _status text; _ended timestamptz; o public.orders%rowtype;
begin
  select stream_id into _stream from public.orders where id = _order_id and buyer_id = _buyer_id;
  if _stream is null then return false; end if;
  select status,ended_at into _status,_ended from public.live_streams where id = _stream for update;
  if not found or _ended is not null or _status not in ('live','paused') then return false; end if;
  select * into o from public.orders where id = _order_id and buyer_id = _buyer_id for update;
  if not found or o.stream_id <> _stream or o.paid_at is not null or o.status in ('cancelled','canceled','refunded') or o.payment_status not in ('awaiting_payment','failed') then return false; end if;
  update public.orders set payment_attempt_at = now() where id = o.id;
  return true;
end $$;
create or replace function public.claim_live_win_payment(_order_id uuid, _buyer_id uuid) returns boolean
language sql security definer set search_path = public, pg_temp as $$ select public.claim_live_win_payment_v2(_order_id,_buyer_id) $$;
revoke all on function public.claim_live_win_payment_v2(uuid,uuid),public.claim_live_win_payment(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_live_win_payment_v2(uuid,uuid),public.claim_live_win_payment(uuid,uuid) to service_role;
