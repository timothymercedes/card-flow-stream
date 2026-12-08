-- The two live functions part 10 replaces, exactly as they were on the live site on Dec 8 2026 (read-only copy).
-- run.sh proves these are byte-for-byte the live versions by comparing fingerprints read from the live database.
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
$function$

;
CREATE OR REPLACE FUNCTION public.create_giveaway_order(_giveaway_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _g giveaways%ROWTYPE;
  _stream_title text;
  _full_name text; _addr text; _city text; _state text; _zip text; _country text;
  _order_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO _g FROM giveaways WHERE id = _giveaway_id;
  IF _g IS NULL THEN RAISE EXCEPTION 'Giveaway not found'; END IF;
  IF _g.winner_id IS NULL THEN RAISE EXCEPTION 'No winner yet'; END IF;
  IF _g.seller_id <> auth.uid() AND _g.winner_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the host or winner can finalize this giveaway';
  END IF;

  SELECT id INTO _order_id FROM orders
  WHERE seller_id = _g.seller_id AND buyer_id = _g.winner_id
    AND stream_id = _g.stream_id
    AND title = 'Giveaway — ' || COALESCE(_g.prize_label, 'Prize')
  LIMIT 1;
  IF _order_id IS NOT NULL THEN
    UPDATE orders SET is_giveaway = true WHERE id = _order_id AND is_giveaway = false;
    RETURN _order_id;
  END IF;

  SELECT title INTO _stream_title FROM live_streams WHERE id = _g.stream_id;

  SELECT COALESCE(p.full_name, p.username, 'Winner'),
         COALESCE(p.address_line1, ''), COALESCE(p.address_city, ''),
         COALESCE(p.address_state, ''), COALESCE(p.address_zip, ''),
         COALESCE(p.address_country, 'US')
    INTO _full_name, _addr, _city, _state, _zip, _country
  FROM profiles p WHERE p.id = _g.winner_id;

  INSERT INTO orders (
    buyer_id, seller_id, title, description, amount,
    stream_id, status, payment_status, paid_at, is_giveaway,
    ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country
  ) VALUES (
    _g.winner_id, _g.seller_id,
    'Giveaway — ' || COALESCE(_g.prize_label, 'Prize'),
    'Giveaway prize from ' || COALESCE(_stream_title, 'live stream') || ' (shipping covered by host)',
    0,
    _g.stream_id, 'pending', 'paid', now(), true,
    _full_name, _addr, _city, _state, _zip, _country
  ) RETURNING id INTO _order_id;

  RETURN _order_id;
END;
$function$

;
