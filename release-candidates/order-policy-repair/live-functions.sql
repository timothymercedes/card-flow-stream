CREATE OR REPLACE FUNCTION public.orders_auction_round_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx text;
  v_line text;
  v_frames text[] := ARRAY[]::text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.auction_round IS DISTINCT FROM OLD.auction_round
       OR (OLD.auction_round IS NOT NULL AND NEW.stream_id IS DISTINCT FROM OLD.stream_id) THEN
      RAISE EXCEPTION 'The show round of an order cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.auction_round IS NULL THEN
    RETURN NEW;
  END IF;
  GET DIAGNOSTICS v_ctx = PG_CONTEXT;
  FOREACH v_line IN ARRAY string_to_array(v_ctx, E'\n') LOOP
    IF v_line ~ '^(PL/pgSQL|SQL) function ' THEN v_frames := v_frames || v_line; END IF;
  END LOOP;
  IF NEW.stream_id IS NULL
     OR COALESCE(array_length(v_frames, 1), 0) < 2
     OR v_frames[2] !~ '^PL/pgSQL function (public\.)?finalize_auction_round\(uuid\) line [0-9]+ at SQL statement$'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p
                     WHERE p.oid = to_regprocedure('public.finalize_auction_round(uuid)')
                       AND p.prosecdef AND pg_get_userbyid(p.proowner) = current_user) THEN
    RAISE EXCEPTION 'Only auction settlement can assign a show round to an order' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;


CREATE OR REPLACE FUNCTION public.orders_check_tracking_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _tn text;
  _other record;
BEGIN
  IF NEW.tracking_number IS NULL OR NEW.tracking_number IS NOT DISTINCT FROM OLD.tracking_number THEN
    RETURN NEW;
  END IF;
  _tn := upper(regexp_replace(NEW.tracking_number, '[\s-]', '', 'g'));
  IF auth.uid() IS NOT NULL THEN
    IF length(_tn) < 8 OR length(_tn) > 40 OR _tn !~ '^[A-Z0-9]+$'
       OR _tn ~ '^(.)\1+$'
       OR position(_tn in '01234567890123456789012345678901234567890') > 0
       OR position(_tn in '98765432109876543210987654321098765432109') > 0
       OR _tn ~ '(TEST|FAKE|NONE|NULL|XXXX)' THEN
      RAISE EXCEPTION 'invalid_tracking_number' USING HINT = 'Enter the real tracking number from your shipping label.';
    END IF;
  END IF;
  SELECT o.id, o.seller_id INTO _other FROM public.orders o
   WHERE o.id <> NEW.id AND o.tracking_number IS NOT NULL
     AND upper(regexp_replace(o.tracking_number, '[\s-]', '', 'g')) = _tn
   LIMIT 1;
  IF FOUND THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
    VALUES (NEW.seller_id, 'tracking_reuse',
            CASE WHEN _other.seller_id IS DISTINCT FROM NEW.seller_id THEN 'high' ELSE 'medium' END,
            'review', jsonb_build_object('order_id', NEW.id, 'other_order_id', _other.id, 'cross_seller', _other.seller_id IS DISTINCT FROM NEW.seller_id));
  END IF;
  RETURN NEW;
END $function$;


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


CREATE OR REPLACE FUNCTION public.orders_guard_payout_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (auth.role() = 'service_role' AND auth.uid() IS NULL)
     OR current_user IN ('postgres','supabase_admin','service_role') THEN
    RETURN NEW;
  END IF;
  IF NEW.payout_eligible_at IS DISTINCT FROM OLD.payout_eligible_at
     OR NEW.payout_held IS DISTINCT FROM OLD.payout_held
     OR NEW.payout_hold_reason IS DISTINCT FROM OLD.payout_hold_reason
     OR NEW.carrier_delivered_at IS DISTINCT FROM OLD.carrier_delivered_at
     OR NEW.envelope_mailed_at IS DISTINCT FROM OLD.envelope_mailed_at
     OR NEW.buyer_received_at IS DISTINCT FROM OLD.buyer_received_at
     OR NEW.payout_paid_at IS DISTINCT FROM OLD.payout_paid_at
     OR NEW.payout_paid_amount_cents IS DISTINCT FROM OLD.payout_paid_amount_cents THEN
    RAISE EXCEPTION 'Payout fields can only be changed by the payout system';
  END IF;
  RETURN NEW;
END $function$;


CREATE OR REPLACE FUNCTION public.orders_protect_payout_release()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_active_disputes integer;
BEGIN
  IF OLD.payout_held = true AND NEW.payout_held = false THEN
    SELECT count(*) INTO v_active_disputes
    FROM public.disputes
    WHERE order_id = NEW.id
      AND (status NOT IN ('closed', 'dismissed') OR closed_at IS NULL);

    IF v_active_disputes > 0 THEN
      RAISE EXCEPTION 'Order payout cannot be released while % dispute(s) remain open or unresolved on order %.', v_active_disputes, NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;


CREATE OR REPLACE FUNCTION public.orders_restrict_client_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _role text := auth.role();
  _is_admin boolean;
BEGIN
  -- Trusted backend check: service_role key or direct database connection
  IF (_role = 'service_role' AND _uid IS NULL)
     OR session_user IN ('postgres', 'supabase_admin')
  THEN
    RETURN NEW;
  END IF;

  -- Block unauthenticated callers
  IF _uid IS NULL OR _role = 'anon' OR _role IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update orders';
  END IF;

  -- Identity, financial totals, and Stripe accounting fields are immutable for ALL client sessions (including admin/owner)
  IF NEW.id <> OLD.id
     OR NEW.buyer_id <> OLD.buyer_id
     OR NEW.seller_id <> OLD.seller_id
     OR NEW.listing_id IS DISTINCT FROM OLD.listing_id
     OR NEW.amount <> OLD.amount
     OR NEW.shipping_amount <> OLD.shipping_amount
     OR NEW.quantity <> OLD.quantity
     OR NEW.commission_rate <> OLD.commission_rate
     OR NEW.commission_amount IS DISTINCT FROM OLD.commission_amount
     OR NEW.seller_payout_amount IS DISTINCT FROM OLD.seller_payout_amount
     OR NEW.seller_stripe_account_id IS DISTINCT FROM OLD.seller_stripe_account_id
     OR NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id
     OR NEW.stripe_charge_id IS DISTINCT FROM OLD.stripe_charge_id
     OR NEW.tax_cents IS DISTINCT FROM OLD.tax_cents
     OR NEW.final_charged_total_cents IS DISTINCT FROM OLD.final_charged_total_cents
     OR NEW.order_group_id IS DISTINCT FROM OLD.order_group_id
     OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'Financial and identity fields cannot be modified';
  END IF;

  _is_admin := public.has_role(_uid, 'admin') OR public.has_role(_uid, 'owner');
  IF _is_admin THEN
    -- Admin clients cannot mark an unpaid order as paid or fabricate payment timestamps
    IF NEW.payment_status = 'paid' AND OLD.payment_status <> 'paid' THEN
      RAISE EXCEPTION 'Admin client cannot mark order paid directly; payment must be confirmed by Stripe';
    END IF;
    IF NEW.paid_at IS DISTINCT FROM OLD.paid_at AND OLD.paid_at IS NULL THEN
      RAISE EXCEPTION 'paid_at timestamp cannot be set by client';
    END IF;
    -- Legitimate administrative workflows (refunds, cancellations, fulfillment notes, stream detachment) are permitted
    RETURN NEW;
  END IF;

  -- Additional immutable fields for non-admin clients (buyers and sellers)
  IF NEW.stream_id IS DISTINCT FROM OLD.stream_id
     OR NEW.payment_status <> OLD.payment_status
     OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
     OR NEW.title <> OLD.title
  THEN
    RAISE EXCEPTION 'This field cannot be modified';
  END IF;

  IF _uid = OLD.buyer_id THEN
    -- Buyers may only edit shipping address fields, and only before payment
    IF OLD.payment_status <> 'awaiting_payment' THEN
      IF NEW.ship_name IS DISTINCT FROM OLD.ship_name
         OR NEW.ship_address IS DISTINCT FROM OLD.ship_address
         OR NEW.ship_city IS DISTINCT FROM OLD.ship_city
         OR NEW.ship_state IS DISTINCT FROM OLD.ship_state
         OR NEW.ship_zip IS DISTINCT FROM OLD.ship_zip
         OR NEW.ship_country IS DISTINCT FROM OLD.ship_country
      THEN
        RAISE EXCEPTION 'Shipping address is locked once the order is paid';
      END IF;
    END IF;

    -- Buyers cannot touch fulfillment fields
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number
       OR NEW.tracking_url IS DISTINCT FROM OLD.tracking_url
       OR NEW.carrier IS DISTINCT FROM OLD.carrier
       OR NEW.shipped_at IS DISTINCT FROM OLD.shipped_at
       OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
       OR NEW.condition IS DISTINCT FROM OLD.condition
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.item_image_url IS DISTINCT FROM OLD.item_image_url
    THEN
      RAISE EXCEPTION 'Buyers cannot modify fulfillment fields';
    END IF;
  ELSIF _uid = OLD.seller_id THEN
    -- Sellers may only edit fulfillment-related fields
    IF NEW.ship_name IS DISTINCT FROM OLD.ship_name
       OR NEW.ship_address IS DISTINCT FROM OLD.ship_address
       OR NEW.ship_city IS DISTINCT FROM OLD.ship_city
       OR NEW.ship_state IS DISTINCT FROM OLD.ship_state
       OR NEW.ship_zip IS DISTINCT FROM OLD.ship_zip
       OR NEW.ship_country IS DISTINCT FROM OLD.ship_country
    THEN
      RAISE EXCEPTION 'Sellers cannot modify the buyer''s shipping address';
    END IF;

    IF NEW.status NOT IN ('pending', 'shipped', 'delivered', 'cancelled', 'refunded', 'disputed') THEN
      RAISE EXCEPTION 'Invalid order status';
    END IF;
  ELSE
    RAISE EXCEPTION 'Not authorized to update this order';
  END IF;

  RETURN NEW;
END;
$function$;


CREATE OR REPLACE FUNCTION public.orders_seller_outcome_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF auth.uid() IS DISTINCT FROM OLD.seller_id THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status IN ('delivered','refunded') OR OLD.status IN ('delivered','refunded')) THEN
    RAISE EXCEPTION 'Delivered and refunded status is set only by carrier tracking, buyer confirmation or a confirmed refund' USING ERRCODE = '42501';
  END IF;
  IF NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
     OR NEW.shipping_status IS DISTINCT FROM OLD.shipping_status
     OR NEW.first_scan_at IS DISTINCT FROM OLD.first_scan_at
     OR NEW.lost_marked_at IS DISTINCT FROM OLD.lost_marked_at
     OR NEW.refunded_at IS DISTINCT FROM OLD.refunded_at
     OR NEW.refunded_amount IS DISTINCT FROM OLD.refunded_amount
     OR NEW.refunded_tax_cents IS DISTINCT FROM OLD.refunded_tax_cents THEN
    RAISE EXCEPTION 'Delivery and refund records cannot be changed by the seller' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;


CREATE OR REPLACE FUNCTION public.orders_shipping_snapshot_locked()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.shipping_settings_snapshot IS DISTINCT FROM OLD.shipping_settings_snapshot THEN
    RAISE EXCEPTION 'The shipping settings recorded on an order cannot be changed';
  END IF;
  RETURN NEW;
END $function$;

