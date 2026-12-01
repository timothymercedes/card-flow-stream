-- ISOLATED REVIEW ONLY. No application imports or shared-database migration.
-- Posting seller deductions requires provider-backed recovery of transferred funds.
CREATE TABLE public.shipping_label_cost_events (
  transaction_id text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id),
  seller_id uuid NOT NULL,
  shipment_key text NOT NULL,
  cost_cents bigint NOT NULL CHECK (cost_cents > 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  carrier text,
  confirmed_refund_cents bigint NOT NULL DEFAULT 0 CHECK (confirmed_refund_cents >= 0 AND confirmed_refund_cents <= cost_cents),
  refund_id text UNIQUE,
  requested_refund_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.shipping_label_cost_events TO service_role;
ALTER TABLE public.shipping_label_cost_events ENABLE ROW LEVEL SECURITY;
-- No browser grants or policies: both creation and refunds are service-only.

CREATE FUNCTION public.shipping_label_review_key(o public.orders) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
 SELECT md5(concat_ws('|',o.seller_id,o.buyer_id,COALESCE(o.stripe_payment_intent_id,o.id::text)))
$$;
REVOKE ALL ON FUNCTION public.shipping_label_review_key(public.orders) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_label_review_key(public.orders) TO service_role;

CREATE FUNCTION public.shipping_label_review_liability(_order_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 WITH anchor AS (SELECT shipping_label_review_key(o) AS key FROM orders o WHERE id=_order_id),
 costs AS (SELECT COALESCE(sum(cost_cents-confirmed_refund_cents),0) AS value FROM shipping_label_cost_events WHERE shipment_key=(SELECT key FROM anchor)),
 credit AS (SELECT COALESCE(sum(round(shipping_amount*100)),0) AS value FROM orders o
   WHERE payment_status='paid' AND shipping_label_review_key(o)=(SELECT key FROM anchor))
 SELECT GREATEST(0,(SELECT value FROM costs)-(SELECT value FROM credit))::bigint
$$;
REVOKE ALL ON FUNCTION public.shipping_label_review_liability(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_label_review_liability(uuid) TO service_role;

CREATE FUNCTION public.record_label_purchase(_order_id uuid,_label_cost_cents bigint,_carrier text,_transaction_id text,_currency text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders; old public.shipping_label_cost_events; key text;
BEGIN
 IF _currency IS DISTINCT FROM 'USD' OR _label_cost_cents IS NULL OR _label_cost_cents<=0 OR NULLIF(trim(_transaction_id),'') IS NULL THEN RAISE EXCEPTION 'Invalid purchased label'; END IF;
 SELECT * INTO STRICT o FROM orders WHERE id=_order_id;
 IF o.payment_status IS DISTINCT FROM 'paid' OR COALESCE(o.is_giveaway,false) THEN RAISE EXCEPTION 'Not a paid commerce shipment'; END IF;
 key := public.shipping_label_review_key(o);
 PERFORM pg_advisory_xact_lock(hashtextextended(key,0));
 PERFORM id FROM orders WHERE shipping_label_review_key(orders)=key ORDER BY id FOR UPDATE;
 INSERT INTO shipping_label_cost_events(transaction_id,order_id,seller_id,shipment_key,cost_cents,currency,carrier)
 VALUES(_transaction_id,o.id,o.seller_id,key,_label_cost_cents,_currency,_carrier) ON CONFLICT(transaction_id) DO NOTHING;
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id;
 IF old.order_id<>o.id OR old.cost_cents<>_label_cost_cents OR old.currency<>_currency OR old.shipment_key<>key THEN RAISE EXCEPTION 'Conflicting carrier transaction replay'; END IF;
 RETURN public.shipping_label_review_liability(o.id);
END $$;
REVOKE ALL ON FUNCTION public.record_label_purchase(uuid,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_label_purchase(uuid,bigint,text,text,text) TO service_role;

CREATE FUNCTION public.record_label_refund(_transaction_id text,_refund_id text,_refund_cents bigint,_status text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.shipping_label_cost_events;
BEGIN
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id;
 PERFORM pg_advisory_xact_lock(hashtextextended(old.shipment_key,0));
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id FOR UPDATE;
 IF _status IS DISTINCT FROM 'SUCCESS' THEN RETURN public.shipping_label_review_liability(old.order_id); END IF;
 IF NULLIF(trim(_refund_id),'') IS NULL OR _refund_cents IS NULL OR _refund_cents<0 OR _refund_cents>old.cost_cents THEN RAISE EXCEPTION 'Invalid confirmed refund'; END IF;
 IF old.refund_id IS NOT NULL AND (old.refund_id<>_refund_id OR old.confirmed_refund_cents<>_refund_cents) THEN RAISE EXCEPTION 'Conflicting refund replay'; END IF;
 UPDATE shipping_label_cost_events SET refund_id=_refund_id,confirmed_refund_cents=_refund_cents WHERE transaction_id=_transaction_id;
 RETURN public.shipping_label_review_liability(old.order_id);
END $$;
REVOKE ALL ON FUNCTION public.record_label_refund(text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_label_refund(text,text,bigint,text) TO service_role;
