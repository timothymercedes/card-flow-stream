-- Rehearsal base, throwaway local database only. Runs after the PB Bazaar real-payments package (already live), and
-- adds what live has today that the structure snapshot lacks, with invented suppliers and accounts.
CREATE TABLE IF NOT EXISTS public.bazaar_order_shipments (order_id uuid PRIMARY KEY REFERENCES public.bazaar_orders(id), carrier text NOT NULL, tracking_number text NOT NULL,
  shipped_at timestamptz NOT NULL DEFAULT now(), shipped_by uuid NOT NULL, delivered_at timestamptz, delivered_by uuid,
  CHECK (length(btrim(carrier)) BETWEEN 2 AND 40), CHECK (length(btrim(tracking_number)) BETWEEN 4 AND 80));
CREATE TABLE IF NOT EXISTS public.bazaar_order_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.bazaar_orders(id), amount_cents integer NOT NULL,
  reason text NOT NULL, cancel_order boolean NOT NULL DEFAULT false, state text NOT NULL DEFAULT 'requested', stripe_refund_id text UNIQUE, restocked boolean NOT NULL DEFAULT false, failure text,
  requested_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_order_item_fulfillments_status_check') THEN
    ALTER TABLE public.bazaar_order_item_fulfillments ADD CONSTRAINT bazaar_order_item_fulfillments_status_check CHECK (status IN ('awaiting_admin_authorization','authorized','submitted','fulfilled','canceled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_orders_status_check') THEN
    ALTER TABLE public.bazaar_orders ADD CONSTRAINT bazaar_orders_status_check CHECK (status IN ('pending_payment','awaiting_fulfillment_approval','paid_inventory_exception','fulfillment_authorized','shipped','delivered','canceled','payment_failed','expired'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_order_item_fulfillments_pkey') THEN
    ALTER TABLE public.bazaar_order_item_fulfillments ADD PRIMARY KEY (order_item_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_suppliers_pkey') THEN ALTER TABLE public.bazaar_suppliers ADD PRIMARY KEY (id); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_orders_pkey') THEN ALTER TABLE public.bazaar_orders ADD PRIMARY KEY (id); END IF;
END $$;
-- As on the live site: the notifications table refuses unknown types, and the invented accounts accept in-app notices.
DO $d$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN
  CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END $d$;
INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;
INSERT INTO public.bazaar_suppliers(id, name, kind, status, is_demo) VALUES
 ('00000000-0000-0000-0000-000000000201','CJdropshipping','cj','connected',false),
 ('00000000-0000-0000-0000-000000000202','Shopify','other','connected',false),
 ('00000000-0000-0000-0000-000000000203','Demo Supplier','demo','demo',true);
-- Real PB Bazaar payments are open on the live site today.
UPDATE public.bazaar_payment_release SET live_enabled = true WHERE id = true;

-- One paid order with one line per supplier given. _n is the last two digits of every id it creates.
CREATE FUNCTION public.rehearsal_order(_n text, _env text, _suppliers uuid[], _cost integer, _profit integer, _subtotal integer, _status text DEFAULT 'awaiting_fulfillment_approval') RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_order uuid := ('00000000-0000-0000-0000-0000000a00' || _n)::uuid; v_item uuid; i integer := 0; s uuid;
BEGIN
  INSERT INTO public.bazaar_orders(id,order_number,buyer_id,store_id,source,status,environment,currency,subtotal_cents,shipping_cents,tax_cents,total_cents,tax_calculation_status,tax_provider,tax_jurisdiction,tax_state,shipping_region,shipping_country,paid_at)
  VALUES (v_order, 'BZ-REH00000' || _n, '00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now',_status,_env,'usd',_subtotal,500,100,_subtotal+600,'quoted_verified','stripe_tax','US-NY-10001','NY','NY','US',
    CASE WHEN _status = 'pending_payment' THEN NULL ELSE now() END);
  INSERT INTO public.bazaar_order_private_details(order_id,stripe_checkout_session_id,idempotency_key,landed_cost_cents,profit_cents) VALUES (v_order, 'cs_' || _n, 'idem_' || _n, _cost, _profit);
  FOREACH s IN ARRAY _suppliers LOOP
    i := i + 1; v_item := ('00000000-0000-0000-0000-0000000b' || i::text || '0' || _n)::uuid;
    INSERT INTO public.bazaar_order_items(id,order_id,product_id,variant_id,title,variant_label,quantity,unit_price_cents,line_total_cents)
    VALUES (v_item, v_order, '00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000120','Desk Lamp','Blue',1,_subtotal,_subtotal);
    INSERT INTO public.bazaar_order_item_fulfillments(order_item_id,supplier_id,supplier_product_ref,supplier_variant_ref,supplier_unit_cost_cents,supplier_shipping_cents,status)
    VALUES (v_item, s, 'P1', 'V1', _cost, 0, 'awaiting_admin_authorization');
  END LOOP;
  RETURN v_order;
END $$;
