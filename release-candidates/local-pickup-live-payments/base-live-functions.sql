-- The live definitions (read Dec 25 2026, migration 0232) of the two payment steps this change replaces and the
-- database-kind check they use. run.sh proves by hash that these are byte-for-byte what is running live.
CREATE TABLE IF NOT EXISTS public.payment_environment_config (id boolean PRIMARY KEY DEFAULT true CHECK (id), mode text NOT NULL CHECK (mode IN ('test','live')));
ALTER TABLE public.payment_environment_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_environment_config FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.pickup_test_database_allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ SELECT COALESCE((SELECT mode='test' FROM public.payment_environment_config WHERE id),false); $function$;
CREATE OR REPLACE FUNCTION public.pickup_checkout_open(_buyer uuid, _listing uuid, _merchandise_cents bigint, _seller_payout_cents bigint, _environment text, _policy_version text, _accepted_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _seller uuid; _title text; _image text; _city text; _stock integer; _sold integer; _order uuid; c public.pickup_checkouts%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
BEGIN IF NOT public.pickup_test_database_allowed() THEN RAISE EXCEPTION 'Test pickup payments require the isolated testing database'; END IF;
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
CREATE OR REPLACE FUNCTION public.pickup_checkout_paid(_order_id uuid, _payment_reference text, _paid_cents bigint, _currency text, _environment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE;
BEGIN IF NOT public.pickup_test_database_allowed() THEN RAISE EXCEPTION 'Test pickup payments require the isolated testing database'; END IF;
  IF COALESCE(btrim(_payment_reference),'') = '' THEN RAISE EXCEPTION 'a payment reference is required'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: no pickup checkout exists for this payment'; END IF;
  IF c.status = 'paid' AND c.payment_reference = _payment_reference THEN RETURN jsonb_build_object('already', true, 'tax_cents', c.tax_cents, 'tax_reference', c.tax_reference, 'tax_transaction_reference', c.tax_transaction_reference); END IF;
  IF c.status = 'returned' AND c.payment_reference = _payment_reference THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: this payment was already sent back'; END IF;
  IF c.status <> 'quoted' THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the checkout is %', c.status; END IF;
  IF c.expires_at + interval '10 minutes' < now() THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the payment window ended'; END IF;
  IF _environment IS DISTINCT FROM c.environment OR lower(COALESCE(_currency,'')) <> 'usd' OR _paid_cents IS DISTINCT FROM c.total_cents THEN
    RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the payment does not match the price shown'; END IF;
  UPDATE public.orders SET payment_status = 'paid', paid_at = now(), stripe_payment_intent_id = _payment_reference WHERE id = _order_id;
  UPDATE public.pickup_checkouts SET status = 'paid', payment_reference = _payment_reference, paid_at = now() WHERE order_id = _order_id;
  IF c.tax_cents > 0 THEN
    INSERT INTO public.pickup_tax_ledger(order_id, environment, kind, amount_cents, jurisdiction, reference, idem_key)
    VALUES (_order_id, c.environment, 'collected', c.tax_cents, c.tax_jurisdiction, c.tax_reference, 'collected:' || _order_id::text);
  END IF;
  -- Wallet credit held for this purchase is spent now, exactly once. If it is no longer held, the card payment goes straight back.
  IF c.credit_applied_cents > 0 AND public.compensation_settle('pickup:' || _order_id::text, c.credit_applied_cents) IS DISTINCT FROM c.credit_applied_cents THEN
    RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the wallet credit for this purchase is no longer held'; END IF;
  BEGIN
    PERFORM public.pickup_begin(_order_id, c.merchandise_cents, c.protection_fee_cents, c.policy_version, c.policy_accepted_at);
  EXCEPTION WHEN raise_exception THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: %', SQLERRM; END;
  RETURN jsonb_build_object('already', false, 'tax_cents', c.tax_cents, 'tax_reference', c.tax_reference, 'tax_transaction_reference', NULL);
END $function$;
REVOKE ALL ON FUNCTION public.pickup_test_database_allowed() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pickup_test_database_allowed() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_open(uuid,uuid,bigint,bigint,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_open(uuid,uuid,bigint,bigint,text,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_paid(uuid,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_paid(uuid,text,bigint,text,text) TO service_role;
