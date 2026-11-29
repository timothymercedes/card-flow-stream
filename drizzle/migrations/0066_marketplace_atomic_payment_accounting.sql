ALTER TYPE public.platform_revenue_kind ADD VALUE IF NOT EXISTS 'shipping_margin';

CREATE OR REPLACE FUNCTION public.fulfill_marketplace_payment_atomic(
  _event_id text, _event_type text, _pi text, _charge text,
  _order_ids uuid[], _buyer uuid, _seller uuid, _amount_cents bigint,
  _intl_fee_cents bigint DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE
  o public.orders%ROWTYPE;
  entry record;
  existing public.platform_revenue%ROWTYPE;
  expected_count integer;
  actual_count integer := 0;
  charged_total bigint := 0;
  inserted_entries integer := 0;
  changed_orders integer := 0;
  inserted_count integer;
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
  -- Serializes retries and distinct Stripe events for the same payment intent.
  PERFORM pg_advisory_xact_lock(hashtextextended('marketplace-payment:' || _pi, 0));
  FOR o IN SELECT * FROM public.orders WHERE id = ANY(_order_ids) ORDER BY id FOR UPDATE LOOP
    actual_count := actual_count + 1;
    IF o.buyer_id <> _buyer OR o.seller_id <> _seller OR o.stream_id IS NOT NULL
       OR o.is_giveaway OR o.status = 'cancelled'
       OR o.payment_status NOT IN ('awaiting_payment','failed','paid') THEN
      RAISE EXCEPTION 'Marketplace order % is not eligible for this payment', o.id;
    END IF;
    IF o.stripe_payment_intent_id IS NOT NULL AND o.stripe_payment_intent_id <> _pi THEN
      RAISE EXCEPTION 'Marketplace order % belongs to another payment intent', o.id;
    END IF;
    IF o.commission_amount IS NULL OR o.seller_payout_amount IS NULL
       OR o.final_charged_total_cents <= 0 THEN
      RAISE EXCEPTION 'Marketplace order % lacks checkout accounting', o.id;
    END IF;
    charged_total := charged_total + o.final_charged_total_cents;
    IF o.final_charged_total_cents <> round(o.amount * 100)::bigint
       + COALESCE(o.platform_fee_cents,0) + o.tax_cents
       + COALESCE(o.buyer_processing_fee_cents,0) + COALESCE(o.insurance_fee_cents,0) THEN
      RAISE EXCEPTION 'Marketplace order % itemization does not reconcile', o.id;
    END IF;
  END LOOP;
  IF actual_count <> expected_count OR charged_total <> _amount_cents THEN
    RAISE EXCEPTION 'Marketplace payment amount/order set does not reconcile';
  END IF;

  -- Existing categories only: platform/processing fees remain separately recorded
  -- in the checkout's order ledger, not invented as new revenue categories.
  FOR entry IN
    SELECT o.id AS order_id, 'marketplace_commission'::public.platform_revenue_kind AS kind,
      round(o.commission_amount * 100)::bigint AS cents,
      jsonb_build_object('order_ids',_order_ids,'platform_fee_cents',o.platform_fee_cents,
        'buyer_processing_fee_cents',o.buyer_processing_fee_cents,'final_charged_total_cents',o.final_charged_total_cents) AS meta
      FROM public.orders o WHERE o.id = ANY(_order_ids) AND o.commission_amount > 0
    UNION ALL
    SELECT o.id, 'sales_tax_collected'::public.platform_revenue_kind, o.tax_cents::bigint,
      jsonb_build_object('jurisdiction',o.tax_jurisdiction,'provider',o.tax_provider,'country',o.tax_country,'state',o.tax_state)
      FROM public.orders o WHERE o.id = ANY(_order_ids) AND o.tax_cents > 0
    UNION ALL
    SELECT first_order, 'intl_processing_fee'::public.platform_revenue_kind, _intl_fee_cents,
      jsonb_build_object('order_ids',_order_ids) WHERE _intl_fee_cents > 0
  LOOP
    entry_key := 'marketplace:' || _pi || ':' || entry.kind::text || ':' || entry.order_id::text;
    -- Recognize older event-keyed entries too, allowing recovery of already-paid
    -- orders without duplicating their previously successful ledger posts.
    SELECT * INTO existing FROM public.platform_revenue
      WHERE order_id = entry.order_id AND kind = entry.kind AND stripe_payment_intent_id = _pi
      ORDER BY created_at, id LIMIT 1;
    IF FOUND THEN
      IF existing.amount_cents <> entry.cents OR existing.buyer_id IS DISTINCT FROM _buyer
         OR existing.seller_id IS DISTINCT FROM _seller THEN
        RAISE EXCEPTION 'Existing Marketplace ledger entry does not reconcile';
      END IF;
    ELSE
      INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, buyer_id, order_id,
        stripe_payment_intent_id, stripe_charge_id, stripe_event_id, meta)
      VALUES(entry.kind, entry.cents, _seller, _buyer, entry.order_id, _pi, _charge, entry_key, entry.meta);
      inserted_entries := inserted_entries + 1;
    END IF;
  END LOOP;

  UPDATE public.orders SET payment_status='paid', paid_at=COALESCE(paid_at,now()),
    stripe_payment_intent_id=_pi, stripe_charge_id=_charge, tax_reconciliation_status='matched'
    WHERE id=ANY(_order_ids) AND payment_status <> 'paid';
  GET DIAGNOSTICS changed_orders = ROW_COUNT;
  -- Commit marker is part of the same transaction; any failure rolls it back.
  INSERT INTO public.processed_webhook_events(provider,event_id,event_type)
    VALUES('stripe',_event_id,_event_type) ON CONFLICT(provider,event_id) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  RETURN jsonb_build_object('received',true,'duplicate',changed_orders=0 AND inserted_entries=0,
    'orders_paid',changed_orders,'ledger_entries_created',inserted_entries,'charged_total_cents',charged_total);
END;
$function$;
REVOKE ALL ON FUNCTION public.fulfill_marketplace_payment_atomic(text,text,text,text,uuid[],uuid,uuid,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_marketplace_payment_atomic(text,text,text,text,uuid[],uuid,uuid,bigint,bigint) TO service_role;
COMMENT ON FUNCTION public.fulfill_marketplace_payment_atomic(text,text,text,text,uuid[],uuid,uuid,bigint,bigint) IS 'Verified Marketplace payments only. Atomic required ledger, paid transition and event marker; service-only, intent/order-scoped replay recovery. No fee recalculation or Live/retail fulfillment.';