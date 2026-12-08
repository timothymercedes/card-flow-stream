-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 10 of 10: Giveaway prize orders. Needs part 3 (database-drawn winners).
--
-- What is wrong on the live site today (read-only check, Dec 8 2026): after a draw, the prize is meant to
-- appear in the host's orders as a no-charge order ready to ship. That step (create_giveaway_order) has never
-- succeeded: the general order rule orders_guard_client_insert refuses every order that is not unpaid and
-- above zero, so no giveaway prize order exists on the live site (0 of 18 giveaways).
--
-- The fix is deliberately narrow and does not loosen the rule for any ordinary purchase:
--   1. giveaway_prize_orders — a small register no browser can read or write. Only create_giveaway_order adds
--      to it. Kept for good; undoing this part never deletes it.
--   2. create_giveaway_order — rewritten to verify everything itself (below) and to register the prize order
--      before creating it, one per giveaway.
--   3. orders_guard_client_insert — the live rule, word for word, with ONE added exception at the top: an
--      order whose own id is in that register, for a finished giveaway whose recorded winner and host are the
--      order's buyer and seller, and which carries no amount, tax, listing or payment reference. Everything
--      else in the rule is unchanged, and the other order rules (inventory, payout consistency, show round,
--      payment fields) still run on the prize order.
-- What create_giveaway_order now checks: the caller is the host or the recorded winner; the giveaway is
-- finished and its winner really entered it and is not the host; the show belongs to the host; the host covers
-- shipping; no redraw request is waiting; and no prize order already exists for this giveaway (a second call,
-- or two at once, returns the first order). After an approved redraw the earlier prize order is cancelled and
-- marked as replaced in the register, and the new winner gets their own.
CREATE TABLE IF NOT EXISTS public.giveaway_prize_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL,
  winner_id uuid NOT NULL,
  order_id uuid NOT NULL UNIQUE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  superseded_by_request uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS giveaway_prize_orders_one_current ON public.giveaway_prize_orders(giveaway_id) WHERE superseded_at IS NULL;
REVOKE ALL ON public.giveaway_prize_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.giveaway_prize_orders TO service_role;
ALTER TABLE public.giveaway_prize_orders ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_giveaway_order(_giveaway_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _g public.giveaways%ROWTYPE; _me uuid := auth.uid(); _order_id uuid; _stream_title text; _stream_host uuid; _waiting boolean := false;
        _full_name text; _addr text; _city text; _state text; _zip text; _country text; _show uuid;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _g FROM public.giveaways WHERE id = _giveaway_id FOR UPDATE; -- two calls at once queue here
  IF _g.id IS NULL THEN RAISE EXCEPTION 'Giveaway not found'; END IF;
  IF _g.winner_id IS NULL OR _g.status <> 'complete' THEN RAISE EXCEPTION 'No winner yet'; END IF;
  IF _me NOT IN (_g.seller_id, _g.winner_id) THEN
    RAISE EXCEPTION 'Only the host or winner can finalize this giveaway' USING ERRCODE = '42501';
  END IF;
  SELECT p.order_id INTO _order_id FROM public.giveaway_prize_orders p WHERE p.giveaway_id = _g.id AND p.superseded_at IS NULL;
  IF _order_id IS NOT NULL THEN RETURN _order_id; END IF;

  IF _g.winner_id = _g.seller_id OR NOT EXISTS (SELECT 1 FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id AND e.user_id = _g.winner_id) THEN
    RAISE EXCEPTION 'The recorded winner did not enter this giveaway, so no prize order can be created';
  END IF;
  SELECT ls.title, ls.seller_id INTO _stream_title, _stream_host FROM public.live_streams ls WHERE ls.id = _g.stream_id;
  IF _stream_host IS DISTINCT FROM _g.seller_id THEN RAISE EXCEPTION 'This giveaway does not belong to the host''s show'; END IF;
  IF NOT _g.shipping_covered THEN
    RAISE EXCEPTION 'Shipping for this giveaway is not covered by the host, so the prize order must be arranged with PullBid Live Support';
  END IF;
  IF to_regclass('public.giveaway_redraw_requests') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.giveaway_redraw_requests WHERE giveaway_id = $1 AND status = ''pending'')' INTO _waiting USING _g.id;
    IF _waiting THEN RAISE EXCEPTION 'A redraw request is waiting for a decision; the prize order is created once it is decided'; END IF;
  END IF;

  SELECT COALESCE(p.full_name, p.username, 'Winner'), COALESCE(p.address_line1, ''), COALESCE(p.address_city, ''),
         COALESCE(p.address_state, ''), COALESCE(p.address_zip, ''), COALESCE(p.address_country, 'US')
    INTO _full_name, _addr, _city, _state, _zip, _country FROM public.profiles p WHERE p.id = _g.winner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The winner''s account no longer exists'; END IF;

  -- An existing rule allows one order per show, buyer and amount outside auction rounds. A member who wins a
  -- second no-charge prize in the same show therefore gets that order without the show attached (the show
  -- stays on record through the giveaway itself); the first prize keeps it, as the original step intended.
  _show := _g.stream_id;
  IF EXISTS (SELECT 1 FROM public.orders o WHERE o.stream_id = _g.stream_id AND o.buyer_id = _g.winner_id AND o.amount = 0 AND o.auction_round IS NULL) THEN
    _show := NULL;
  END IF;
  _order_id := gen_random_uuid();
  INSERT INTO public.giveaway_prize_orders(giveaway_id, winner_id, order_id, created_by) VALUES (_g.id, _g.winner_id, _order_id, _me);
  INSERT INTO public.orders (id, buyer_id, seller_id, title, description, amount, shipping_amount, quantity, stream_id, status,
                             payment_status, paid_at, is_giveaway, ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country)
  VALUES (_order_id, _g.winner_id, _g.seller_id, 'Giveaway — ' || COALESCE(_g.prize_label, 'Prize'),
          'Giveaway prize from ' || COALESCE(_stream_title, 'live stream') || ' (shipping covered by host)',
          0, 0, 1, _show, 'pending', 'paid', now(), true, _full_name, _addr, _city, _state, _zip, _country);
  INSERT INTO public.audit_log(event_type, actor_id, target_id, stream_id, metadata)
  VALUES ('giveaway_prize_order_created', _me, _g.winner_id, _g.stream_id, jsonb_build_object('giveaway_id', _g.id, 'order_id', _order_id, 'prize', _g.prize_label));
  RETURN _order_id;
END $$;
REVOKE ALL ON FUNCTION public.create_giveaway_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_giveaway_order(uuid) TO authenticated, service_role;

-- The live rule orders_guard_client_insert, unchanged except for the one giveaway-prize exception marked below.
CREATE OR REPLACE FUNCTION public.orders_guard_client_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _role text := auth.role();
  _listing record;
  _committed integer;
BEGIN
  IF (_role = 'service_role' AND _uid IS NULL)
     OR session_user IN ('postgres', 'supabase_admin')
  THEN
    RETURN NEW;
  END IF;

  -- Giveaway prizes (added by the security patch, part 10). The ONLY orders let through here are the ones
  -- create_giveaway_order has just registered in giveaway_prize_orders, a table no browser can write: the
  -- order's own id must be registered there for a finished giveaway whose recorded winner and host are this
  -- order's buyer and seller. Such an order carries no charge of any kind. Every other order continues to
  -- the unchanged checks below.
  IF NEW.is_giveaway IS TRUE AND EXISTS (
       SELECT 1 FROM public.giveaway_prize_orders gpo JOIN public.giveaways g ON g.id = gpo.giveaway_id
        WHERE gpo.order_id = NEW.id AND gpo.superseded_at IS NULL AND gpo.winner_id = NEW.buyer_id
          AND g.status = 'complete' AND g.winner_id = NEW.buyer_id AND g.seller_id = NEW.seller_id
          AND (NEW.stream_id IS NULL OR g.stream_id = NEW.stream_id)) THEN
    IF COALESCE(NEW.amount, 0) <> 0 OR NEW.listing_id IS NOT NULL OR COALESCE(NEW.quantity, 1) <> 1
       OR NEW.stripe_payment_intent_id IS NOT NULL OR NEW.stripe_charge_id IS NOT NULL OR NEW.seller_stripe_account_id IS NOT NULL
       OR COALESCE(NEW.tax_cents, 0) <> 0 OR COALESCE(NEW.final_charged_total_cents, 0) <> 0
       OR NEW.commission_amount IS NOT NULL OR NEW.seller_payout_amount IS NOT NULL THEN
      RAISE EXCEPTION 'A giveaway prize order carries no charge, listing or payment reference';
    END IF;
    NEW.shipping_amount := 0; -- shipping is covered by the host
    RETURN NEW;
  END IF;

  IF _uid IS NULL OR _role = 'anon' OR _role IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create orders';
  END IF;

  IF COALESCE(NEW.payment_status, 'awaiting_payment') <> 'awaiting_payment' THEN
    RAISE EXCEPTION 'Orders must be created unpaid; payment is confirmed by Stripe';
  END IF;

  IF NEW.paid_at IS NOT NULL THEN
    RAISE EXCEPTION 'paid_at cannot be set on client order creation';
  END IF;

  IF NEW.stripe_payment_intent_id IS NOT NULL THEN
    RAISE EXCEPTION 'stripe_payment_intent_id cannot be set on client order creation';
  END IF;

  IF NEW.stripe_charge_id IS NOT NULL THEN
    RAISE EXCEPTION 'stripe_charge_id cannot be set on client order creation';
  END IF;

  IF NEW.seller_stripe_account_id IS NOT NULL THEN
    RAISE EXCEPTION 'seller_stripe_account_id cannot be set on client order creation';
  END IF;

  IF COALESCE(NEW.tax_cents,0) <> 0 OR COALESCE(NEW.final_charged_total_cents,0) <> 0 THEN
    RAISE EXCEPTION 'Tax and charged totals cannot be set on client order creation';
  END IF;

  IF NEW.commission_amount IS NOT NULL OR NEW.seller_payout_amount IS NOT NULL THEN
    RAISE EXCEPTION 'Commission and payout amounts cannot be set on client order creation';
  END IF;

  IF COALESCE(NEW.quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Order quantity must be greater than zero';
  END IF;

  IF COALESCE(NEW.amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Order amount must be greater than zero';
  END IF;

  IF COALESCE(NEW.shipping_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Shipping amount cannot be negative';
  END IF;

  IF NEW.listing_id IS NOT NULL THEN
    SELECT price, quantity, seller_id
    INTO _listing
    FROM public.listings
    WHERE id = NEW.listing_id
    FOR UPDATE;

    IF NOT FOUND OR _listing.price IS NULL OR _listing.price <= 0 THEN
      RAISE EXCEPTION 'Listing is unavailable or does not have a valid price';
    END IF;

    IF NEW.seller_id IS NOT NULL AND NEW.seller_id <> _listing.seller_id THEN
      RAISE EXCEPTION 'Seller ID does not match listing owner';
    END IF;

    IF COALESCE(NEW.amount, 0) + 0.01 < (_listing.price * NEW.quantity) + COALESCE(NEW.shipping_amount, 0) THEN
      RAISE EXCEPTION 'Order amount does not match the listing price';
    END IF;

    SELECT COALESCE(SUM(quantity), 0)
    INTO _committed
    FROM public.orders
    WHERE listing_id = NEW.listing_id
      AND (
        payment_status = 'paid'
        OR (payment_status = 'awaiting_payment' AND created_at >= now() - interval '24 hours')
      );

    IF (_committed + NEW.quantity) > COALESCE(_listing.quantity, 0) THEN
      RAISE EXCEPTION 'Insufficient listing inventory available';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
