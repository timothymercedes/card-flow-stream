-- PB Hub (PB Store) is company-owned retail: PullBid Live is the merchant. Staff post on the company's behalf and never
-- own the goods or receive proceeds. Additive only; existing orders keep company_retail = false and are not rewritten.
ALTER TYPE public.platform_revenue_kind ADD VALUE IF NOT EXISTS 'retail_sale';
ALTER TYPE public.platform_revenue_kind ADD VALUE IF NOT EXISTS 'retail_refund';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS company_retail boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.orders.company_retail IS 'True for PB Hub company retail orders (stamped from the listing at creation, never by a client): no seller commission, earnings, payout account or transfer.';

CREATE OR REPLACE FUNCTION public.orders_company_retail() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.company_retail := COALESCE((SELECT l.channel = 'pb_store' FROM public.listings l WHERE l.id = NEW.listing_id), false);
  ELSE
    NEW.company_retail := OLD.company_retail;
  END IF;
  IF NEW.company_retail AND (COALESCE(NEW.commission_amount, 0) <> 0 OR COALESCE(NEW.seller_payout_amount, 0) <> 0
       OR NEW.seller_stripe_account_id IS NOT NULL) THEN
    RAISE EXCEPTION 'PB Hub retail orders carry no seller commission, earnings or payout account';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.orders_company_retail() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a0_orders_company_retail ON public.orders;
CREATE TRIGGER a0_orders_company_retail BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_company_retail();

CREATE OR REPLACE FUNCTION public.assert_order_payout_consistent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _subtotal numeric; _commission numeric; _payout numeric; _drift numeric; _tax numeric; _charged numeric; _seller_fee numeric;
BEGIN
  IF NEW.payment_status <> 'paid' THEN RETURN NEW; END IF;
  -- PB Hub company retail has no seller side; orders_company_retail() enforces zero commission and earnings.
  IF NEW.company_retail THEN RETURN NEW; END IF;
  IF NEW.commission_amount IS NULL OR NEW.seller_payout_amount IS NULL THEN RETURN NEW; END IF;
  _subtotal := COALESCE(NEW.amount, 0) - COALESCE(NEW.shipping_amount, 0);
  _commission := COALESCE(NEW.commission_amount, 0);
  _payout := COALESCE(NEW.seller_payout_amount, 0);
  _tax := COALESCE(NEW.tax_cents, 0)::numeric / 100;
  _charged := COALESCE(NEW.final_charged_total_cents, 0)::numeric / 100;
  _seller_fee := CASE WHEN NEW.fee_split_mode = 'seller_absorbed' THEN COALESCE(NEW.seller_processing_fee_cents, 0)::numeric / 100 ELSE 0 END;
  IF _seller_fee < 0 OR _seller_fee > _subtotal THEN
    RAISE EXCEPTION 'order % seller processing fee (%) is outside the item price (%)', NEW.id, _seller_fee, _subtotal;
  END IF;
  -- Seller-paid orders must add up to the cent: no allowance that could hide a difference.
  IF NEW.fee_split_mode = 'seller_absorbed' AND round(_commission * 100) + round(_payout * 100) + COALESCE(NEW.seller_processing_fee_cents, 0) <> round(_subtotal * 100) THEN
    RAISE EXCEPTION 'order % payout inconsistent: item % cents is not commission % + payout % + seller fee % cents', NEW.id, round(_subtotal * 100), round(_commission * 100), round(_payout * 100), COALESCE(NEW.seller_processing_fee_cents, 0);
  END IF;
  _drift := ABS((_commission + _payout + _seller_fee) - _subtotal);
  IF _drift > 0.02 THEN
    RAISE EXCEPTION 'order % payout inconsistent: subtotal=% commission=% payout=% seller_fee=% drift=%', NEW.id, _subtotal, _commission, _payout, _seller_fee, _drift;
  END IF;
  IF _payout > _subtotal + 0.02 THEN RAISE EXCEPTION 'order % seller payout (%) exceeds subtotal (%)', NEW.id, _payout, _subtotal; END IF;
  IF _payout < 0 THEN RAISE EXCEPTION 'order % seller payout (%) is below zero', NEW.id, _payout; END IF;
  IF _tax > 0 AND COALESCE(NEW.tax_jurisdiction, '') = '' THEN RAISE EXCEPTION 'order % has tax without jurisdiction', NEW.id; END IF;
  IF _charged > 0 AND _charged + 0.02 < COALESCE(NEW.amount, 0) + _tax THEN
    RAISE EXCEPTION 'order % charged total (%) is below order amount plus tax (%)', NEW.id, _charged, COALESCE(NEW.amount, 0) + _tax;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.fulfill_marketplace_payment_atomic(_event_id text, _event_type text, _pi text, _charge text, _order_ids uuid[], _buyer uuid, _seller uuid, _amount_cents bigint, _intl_fee_cents bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  locked_order record;
  entry record;
  existing record;
  expected_count integer;
  actual_count integer := 0;
  charged_total bigint := 0;
  inserted_entries integer := 0;
  changed_orders integer := 0;
  entry_key text;
  first_order uuid;
BEGIN
  IF COALESCE(_event_id,'') = '' OR COALESCE(_pi,'') = '' OR _buyer IS NULL OR _seller IS NULL
     OR COALESCE(_amount_cents,0) <= 0 OR COALESCE(_intl_fee_cents,0) < 0
     OR _event_type <> 'payment_intent.succeeded' THEN
    RAISE EXCEPTION 'Invalid Marketplace payment input';
  END IF;
  SELECT count(DISTINCT x), min(x::text)::uuid INTO expected_count, first_order FROM unnest(_order_ids) x;
  IF expected_count = 0 OR expected_count <> cardinality(_order_ids) THEN
    RAISE EXCEPTION 'Missing or duplicate Marketplace order IDs';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('marketplace-payment:' || _pi, 0));
  FOR locked_order IN SELECT * FROM public.orders WHERE id=ANY(_order_ids) ORDER BY id FOR UPDATE LOOP
    actual_count := actual_count + 1;
    IF locked_order.buyer_id <> _buyer OR locked_order.seller_id <> _seller OR locked_order.stream_id IS NOT NULL
       OR locked_order.is_giveaway OR locked_order.status='cancelled'
       OR locked_order.payment_status NOT IN ('awaiting_payment','failed','paid') THEN
      RAISE EXCEPTION 'Marketplace order % is not eligible for this payment', locked_order.id;
    END IF;
    IF locked_order.stripe_payment_intent_id IS NOT NULL AND locked_order.stripe_payment_intent_id <> _pi THEN
      RAISE EXCEPTION 'Marketplace order % belongs to another payment intent', locked_order.id;
    END IF;
    IF locked_order.commission_amount IS NULL OR locked_order.seller_payout_amount IS NULL
       OR locked_order.final_charged_total_cents <= 0 THEN
      RAISE EXCEPTION 'Marketplace order % lacks checkout accounting', locked_order.id;
    END IF;
    charged_total := charged_total + locked_order.final_charged_total_cents;
    IF locked_order.final_charged_total_cents <> round(locked_order.amount*100)::bigint
       + COALESCE(locked_order.platform_fee_cents,0) + locked_order.tax_cents
       + COALESCE(locked_order.buyer_processing_fee_cents,0) + COALESCE(locked_order.insurance_fee_cents,0) THEN
      RAISE EXCEPTION 'Marketplace order % itemization does not reconcile', locked_order.id;
    END IF;
  END LOOP;
  IF actual_count <> expected_count OR charged_total <> _amount_cents THEN
    RAISE EXCEPTION 'Marketplace payment amount/order set does not reconcile';
  END IF;
  -- Preserve current accounting categories; platform and processing itemization
  -- remains on orders rather than assigning invented revenue semantics.
  FOR entry IN
    SELECT o.id AS order_id, 'marketplace_commission'::public.platform_revenue_kind AS kind,
      round(o.commission_amount*100)::bigint AS cents,
      jsonb_build_object('order_ids',_order_ids,'platform_fee_cents',o.platform_fee_cents,
        'buyer_processing_fee_cents',o.buyer_processing_fee_cents,'final_charged_total_cents',o.final_charged_total_cents) AS meta, _seller AS seller
      FROM public.orders o WHERE o.id=ANY(_order_ids) AND o.commission_amount>0
    UNION ALL
    SELECT o.id,'sales_tax_collected'::public.platform_revenue_kind,o.tax_cents::bigint,
      jsonb_build_object('jurisdiction',o.tax_jurisdiction,'provider',o.tax_provider,'country',o.tax_country,'state',o.tax_state),
      CASE WHEN o.company_retail THEN NULL ELSE _seller END
      FROM public.orders o WHERE o.id=ANY(_order_ids) AND o.tax_cents>0
    UNION ALL
    SELECT first_order,'intl_processing_fee'::public.platform_revenue_kind,_intl_fee_cents,
      jsonb_build_object('order_ids',_order_ids), _seller WHERE _intl_fee_cents>0
    UNION ALL
    -- PB Hub company retail: the whole sale (items + shipping) is PullBid Live's own revenue; the staff member is attribution only.
    SELECT o.id,'retail_sale'::public.platform_revenue_kind,round(o.amount*100)::bigint,
      jsonb_build_object('division','pb_hub','posted_by',o.seller_id,'shipping_cents',round(COALESCE(o.shipping_amount,0)*100)::bigint,
        'estimated_processing_cents',COALESCE(o.processing_fee_cents,0),'final_charged_total_cents',o.final_charged_total_cents), NULL::uuid
      FROM public.orders o WHERE o.id=ANY(_order_ids) AND o.company_retail
  LOOP
    entry_key := 'marketplace:' || _pi || ':' || entry.kind::text || ':' || entry.order_id::text;
    SELECT * INTO existing FROM public.platform_revenue
      WHERE order_id=entry.order_id AND kind=entry.kind AND stripe_payment_intent_id=_pi
      ORDER BY created_at,id LIMIT 1;
    IF FOUND THEN
      IF existing.amount_cents <> entry.cents OR existing.buyer_id IS DISTINCT FROM _buyer
         OR existing.seller_id IS DISTINCT FROM entry.seller THEN
        RAISE EXCEPTION 'Existing Marketplace ledger entry does not reconcile';
      END IF;
    ELSE
      INSERT INTO public.platform_revenue(kind,amount_cents,seller_id,buyer_id,order_id,
        stripe_payment_intent_id,stripe_charge_id,stripe_event_id,meta)
      VALUES(entry.kind,entry.cents,entry.seller,_buyer,entry.order_id,_pi,_charge,entry_key,entry.meta);
      inserted_entries := inserted_entries + 1;
    END IF;
  END LOOP;
  UPDATE public.orders SET payment_status='paid',paid_at=COALESCE(paid_at,now()),
    stripe_payment_intent_id=_pi,stripe_charge_id=_charge,tax_reconciliation_status='matched'
    WHERE id=ANY(_order_ids) AND payment_status <> 'paid';
  GET DIAGNOSTICS changed_orders = ROW_COUNT;
  INSERT INTO public.processed_webhook_events(provider,event_id,event_type)
    VALUES('stripe',_event_id,_event_type) ON CONFLICT(provider,event_id) DO NOTHING;
  RETURN jsonb_build_object('received',true,'duplicate',changed_orders=0 AND inserted_entries=0,
    'orders_paid',changed_orders,'ledger_entries_created',inserted_entries,'charged_total_cents',charged_total);
END;
$function$;

CREATE OR REPLACE FUNCTION public.run_financial_reconciliation(_since timestamp with time zone DEFAULT (now() - '7 days'::interval))
 RETURNS TABLE(scanned_orders bigint, missing_commission bigint, missing_shipping_margin bigint, payout_drift bigint, new_alerts bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _scanned bigint := 0;
  _missing_comm bigint := 0;
  _missing_ship bigint := 0;
  _drift bigint := 0;
  _alerts bigint := 0;
  _row record;
BEGIN
  SELECT COUNT(*) INTO _scanned
  FROM orders WHERE payment_status='paid' AND created_at >= _since;

  FOR _row IN
    SELECT o.id, o.amount, o.shipping_amount, o.commission_amount
    FROM orders o
    LEFT JOIN platform_revenue pr
      ON pr.order_id = o.id AND pr.kind = 'marketplace_commission'
    WHERE o.payment_status='paid'
      AND o.created_at >= _since
      AND COALESCE(o.commission_amount,0) > 0
      AND pr.id IS NULL
  LOOP
    _missing_comm := _missing_comm + 1;
    INSERT INTO financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
    SELECT 'warning','missing_commission_ledger', _row.id,
           (_row.commission_amount * 100)::bigint,
           jsonb_build_object('subtotal', _row.amount - _row.shipping_amount)
    WHERE NOT EXISTS (
      SELECT 1 FROM financial_integrity_alerts
      WHERE kind='missing_commission_ledger' AND order_id = _row.id AND resolved_at IS NULL
    );
    _alerts := _alerts + 1;
  END LOOP;

  FOR _row IN
    SELECT o.id, o.shipping_amount, o.label_cost_cents
    FROM orders o
    LEFT JOIN platform_revenue pr
      ON pr.order_id = o.id AND pr.kind = 'shipping_margin'
    WHERE o.payment_status='paid'
      AND o.created_at >= _since
      AND o.label_purchased_at IS NOT NULL
      AND pr.id IS NULL
  LOOP
    _missing_ship := _missing_ship + 1;
    INSERT INTO financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
    SELECT 'warning','missing_shipping_margin', _row.id, _row.label_cost_cents,
           jsonb_build_object('shipping_charged_cents',(_row.shipping_amount*100)::int)
    WHERE NOT EXISTS (
      SELECT 1 FROM financial_integrity_alerts
      WHERE kind='missing_shipping_margin' AND order_id = _row.id AND resolved_at IS NULL
    );
    _alerts := _alerts + 1;
  END LOOP;

  FOR _row IN
    SELECT id, amount, shipping_amount, commission_amount, seller_payout_amount,
           ABS((COALESCE(commission_amount,0) + COALESCE(seller_payout_amount,0))
              - (COALESCE(amount,0) - COALESCE(shipping_amount,0))) AS drift
    FROM orders
    WHERE payment_status='paid'
      AND created_at >= _since
      AND NOT company_retail
      AND commission_amount IS NOT NULL
      AND seller_payout_amount IS NOT NULL
      AND ABS((COALESCE(commission_amount,0) + COALESCE(seller_payout_amount,0))
            - (COALESCE(amount,0) - COALESCE(shipping_amount,0))) > 0.02
  LOOP
    _drift := _drift + 1;
    INSERT INTO financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
    SELECT 'critical','payout_drift', _row.id, (_row.drift*100)::bigint,
           jsonb_build_object(
             'subtotal', _row.amount - _row.shipping_amount,
             'commission', _row.commission_amount,
             'payout', _row.seller_payout_amount
           )
    WHERE NOT EXISTS (
      SELECT 1 FROM financial_integrity_alerts
      WHERE kind='payout_drift' AND order_id = _row.id AND resolved_at IS NULL
    );
    _alerts := _alerts + 1;
  END LOOP;

  FOR _row IN
    SELECT o.id, o.tax_cents, o.tax_jurisdiction, o.final_charged_total_cents
    FROM orders o
    LEFT JOIN platform_revenue pr
      ON pr.order_id = o.id AND pr.kind = 'sales_tax_collected'
    WHERE o.payment_status='paid'
      AND o.created_at >= _since
      AND COALESCE(o.tax_cents,0) > 0
      AND (COALESCE(o.tax_jurisdiction,'') = '' OR COALESCE(o.final_charged_total_cents,0) = 0 OR pr.id IS NULL)
  LOOP
    INSERT INTO financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
    SELECT 'critical','tax_integrity_gap', _row.id, _row.tax_cents,
           jsonb_build_object(
             'tax_jurisdiction', _row.tax_jurisdiction,
             'final_charged_total_cents', _row.final_charged_total_cents,
             'missing_tax_ledger', true
           )
    WHERE NOT EXISTS (
      SELECT 1 FROM financial_integrity_alerts
      WHERE kind='tax_integrity_gap' AND order_id = _row.id AND resolved_at IS NULL
    );
    _alerts := _alerts + 1;
  END LOOP;

  scanned_orders := _scanned;
  missing_commission := _missing_comm;
  missing_shipping_margin := _missing_ship;
  payout_drift := _drift;
  new_alerts := _alerts;
  RETURN NEXT;
END;
$function$;
