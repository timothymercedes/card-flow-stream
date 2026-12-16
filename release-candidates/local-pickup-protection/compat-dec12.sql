-- Local Pickup: three steps adjusted to what changed after the package was rehearsed (Dec 12 2026).
-- 1. The seller verification fee counts merchandise only: orders.amount includes shipping, and PB Hub company retail
--    orders (orders.company_retail, 0207) are never a member's sales.
-- 2. A pickup purchase can start only on a member's fixed-price Marketplace listing that is still open.
-- 3. The pickup option can be set only on a Marketplace listing.
CREATE OR REPLACE FUNCTION public.pickup_seller_qualifying_cents(_seller uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN (SELECT COALESCE(sum(GREATEST(round((o.amount - COALESCE(o.shipping_amount,0)) * 100), 0)),0)::bigint FROM public.orders o
   WHERE o.seller_id = _seller AND o.payment_status = 'paid' AND NOT COALESCE(o.company_retail, false) AND COALESCE(o.refunded_amount,0) = 0 AND o.status NOT IN ('cancelled','refunded')
     AND NOT EXISTS (SELECT 1 FROM public.order_pickup_handoffs h WHERE h.order_id = o.id)
     AND NOT EXISTS (SELECT 1 FROM public.order_pickup_details d WHERE d.order_id = o.id)
     AND NOT EXISTS (SELECT 1 FROM public.pickup_checkouts c WHERE c.order_id = o.id));
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_checkout_open(_buyer uuid, _listing uuid, _merchandise_cents bigint, _seller_payout_cents bigint, _environment text, _policy_version text, _accepted_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _seller uuid; _title text; _image text; _city text; _stock integer; _sold integer; _order uuid; c public.pickup_checkouts%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF NOT s.enabled THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF _environment IS DISTINCT FROM 'sandbox' THEN RAISE EXCEPTION 'real pickup payments are not released'; END IF;
  SELECT l.seller_id, l.title, l.image_url, GREATEST(COALESCE(l.quantity,1),1), COALESCE(l.sold_count,0), p.city INTO _seller, _title, _image, _stock, _sold, _city FROM public.listings l JOIN public.listing_pickup_options o ON o.listing_id = l.id AND o.mode <> 'shipping'
    JOIN public.pickup_places p ON p.id = o.place_id AND p.active WHERE l.id = _listing;
  IF NOT FOUND THEN RAISE EXCEPTION 'this item is not offered for local pickup'; END IF;
  -- Dec 12 2026: Local Pickup is for members' fixed-price Marketplace listings. PB Hub and PB Bazaar are company retail, an auction
  -- is paid through the auction, and a listing closed by a sale or a completed trade is no longer for sale.
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND l.channel IS DISTINCT FROM 'marketplace') THEN RAISE EXCEPTION 'this item is not offered for local pickup'; END IF;
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND COALESCE(l.is_auction, false)) THEN RAISE EXCEPTION 'auction items are paid for through the auction'; END IF;
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND l.closed_at IS NOT NULL) THEN RAISE EXCEPTION 'this item has already been sold'; END IF;
  IF _buyer IS NULL OR _buyer = _seller THEN RAISE EXCEPTION 'you cannot buy your own item'; END IF;
  IF COALESCE(_merchandise_cents,0) <= 0 OR COALESCE(_seller_payout_cents,-1) < 0 OR _seller_payout_cents > _merchandise_cents THEN RAISE EXCEPTION 'the item price is not valid'; END IF;
  IF COALESCE(btrim(_policy_version),'') = '' OR _accepted_at IS NULL THEN RAISE EXCEPTION 'the pickup policy was not accepted'; END IF;
  IF NOT public.pickup_identity_valid(_buyer) THEN RAISE EXCEPTION 'verify your ID before paying for a local pickup'; END IF;
  IF NOT public.pickup_identity_valid(_seller) THEN RAISE EXCEPTION 'this seller cannot offer local pickup right now'; END IF;
  IF public.pickup_suspended(_buyer) OR public.pickup_suspended(_seller) THEN RAISE EXCEPTION 'local pickup is suspended for a participant'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pickup-checkout:' || _listing::text, 0));
  PERFORM public.pickup_checkout_expire_due(_listing);
  -- Stock is the listing's own (shared with shipping sales): nothing can be sold twice, and a listing with several units can sell that many.
  IF _sold >= _stock OR (SELECT count(*) FROM public.pickup_checkouts WHERE listing_id = _listing AND status = 'paid'
              AND refunded_merchandise_cents < merchandise_cents) >= _stock THEN RAISE EXCEPTION 'this item has already been sold'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE listing_id = _listing AND status IN ('open','quoted') FOR UPDATE;
  IF FOUND THEN
    IF c.buyer_id <> _buyer THEN RAISE EXCEPTION 'someone else is paying for this item right now'; END IF;
    -- The same buyer starting again: the earlier attempt is closed so only one payment page can ever be valid.
    UPDATE public.pickup_checkouts SET status = 'cancelled', closed_reason = 'the buyer started again' WHERE order_id = c.order_id;
    PERFORM public.compensation_release('pickup:' || c.order_id::text);
    UPDATE public.orders SET status = 'cancelled' WHERE id = c.order_id AND payment_status <> 'paid';
  END IF;
  -- The order carries its listing, so the existing stock, sold-out and Vault ownership rules apply to a pickup exactly as to a shipped sale.
  -- Nothing is shipped: the delivery fields the orders table requires say so, with the public pickup city only (never the address).
  INSERT INTO public.orders(seller_id, buyer_id, listing_id, quantity, item_image_url, title, amount, seller_payout_amount, payment_status, status, shipping_amount, tracking_number, shipping_status,
    ship_name, ship_address, ship_city, ship_zip)
  VALUES (_seller, _buyer, _listing, 1, _image, COALESCE(_title, 'Local Pickup item'), _merchandise_cents / 100.0, _seller_payout_cents / 100.0, 'pending', 'pending', 0, NULL, 'pending_shipment',
    'Local Pickup', 'In-person handover (no shipping)', COALESCE(_city, 'Local Pickup'), '') RETURNING id INTO _order;
  INSERT INTO public.pickup_checkouts(order_id, buyer_id, seller_id, listing_id, environment, merchandise_cents, seller_payout_cents, protection_fee_cents, policy_version, policy_accepted_at, expires_at)
  VALUES (_order, _buyer, _seller, _listing, _environment, _merchandise_cents, _seller_payout_cents, public.pickup_protection_fee_cents(_merchandise_cents), btrim(_policy_version), _accepted_at, now() + interval '32 minutes');
  RETURN jsonb_build_object('order_id', _order, 'previous_session', c.session_reference);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_listing_set(_seller uuid, _listing_id uuid, _mode text, _place_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF _mode IS NULL OR _mode NOT IN ('shipping','pickup','both') THEN RAISE EXCEPTION 'choose shipping, pickup or both'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing_id AND l.seller_id = _seller) THEN RAISE EXCEPTION 'listing not found'; END IF;
  IF _mode = 'shipping' THEN
    DELETE FROM public.listing_pickup_options WHERE listing_id = _listing_id;
    RETURN jsonb_build_object('mode', 'shipping');
  END IF;
  IF EXISTS (SELECT 1 FROM public.listings x WHERE x.id = _listing_id AND x.channel IS DISTINCT FROM 'marketplace') THEN RAISE EXCEPTION 'local pickup is offered on Marketplace listings only'; END IF;
  IF NOT public.pickup_programme_enabled() THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF NOT public.pickup_identity_valid(_seller) THEN RAISE EXCEPTION 'identity verification is required'; END IF;
  IF public.pickup_suspended(_seller) THEN RAISE EXCEPTION 'local pickup is suspended on this account'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pickup_places p WHERE p.id = _place_id AND p.seller_id = _seller AND p.active) THEN RAISE EXCEPTION 'choose one of your pickup places'; END IF;
  INSERT INTO public.listing_pickup_options(listing_id, seller_id, mode, place_id) VALUES (_listing_id, _seller, _mode, _place_id)
  ON CONFLICT (listing_id) DO UPDATE SET mode = EXCLUDED.mode, place_id = EXCLUDED.place_id, seller_id = EXCLUDED.seller_id, updated_at = now();
  RETURN jsonb_build_object('mode', _mode);
END $function$;
