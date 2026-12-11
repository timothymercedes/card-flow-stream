-- Rehearsal stand-ins for the live payout pieces the earnings release step reads and writes. Throwaway database only.
-- The view and the payout record's allowed events are the live definitions, word for word.
ALTER TABLE public.orders ADD COLUMN seller_payout_amount numeric, ADD COLUMN payout_paid_amount_cents integer, ADD COLUMN payout_paid_at timestamptz,
  ADD COLUMN payout_eligible_at timestamptz, ADD COLUMN carrier_delivered_at timestamptz, ADD COLUMN envelope_mailed_at timestamptz, ADD COLUMN payout_held boolean NOT NULL DEFAULT false;
CREATE TABLE public.seller_trust(user_id uuid PRIMARY KEY, pct integer NOT NULL);
CREATE FUNCTION public.seller_release_pct(_seller uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT COALESCE((SELECT pct FROM public.seller_trust WHERE user_id = _seller), 10) $$;
CREATE FUNCTION public.order_payout_block_reason(_order_id uuid) RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN o.payout_held THEN 'payout_hold' WHEN o.payment_status <> 'paid' THEN 'payment_' || o.payment_status ELSE NULL END FROM public.orders o WHERE o.id = _order_id $$;
CREATE VIEW public.v_seller_available_balance AS
 SELECT seller_id,
    COALESCE(sum(GREATEST(0::numeric, floor(COALESCE(seller_payout_amount, 0::numeric) * seller_release_pct(seller_id)::numeric) - COALESCE(payout_paid_amount_cents, 0)::numeric)), 0::numeric)::bigint AS available_cents,
    count(*) AS eligible_orders
   FROM orders o
  WHERE payment_status = 'paid'::text AND COALESCE(refunded_amount, 0::numeric) = 0::numeric AND (carrier_delivered_at IS NOT NULL OR envelope_mailed_at IS NOT NULL) AND payout_eligible_at IS NOT NULL AND payout_eligible_at <= now() AND payout_paid_at IS NULL AND order_payout_block_reason(id) IS NULL
  GROUP BY seller_id;
CREATE TABLE public.payout_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, amount_cents integer NOT NULL, status text NOT NULL DEFAULT 'requested', created_at timestamptz DEFAULT now());
CREATE TABLE public.payout_ledger_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, order_id uuid,
  event text NOT NULL CHECK (event IN ('release_scheduled','screening_passed','hold_placed','hold_released','payout_allocated','adjustment','admin_decision')),
  amount_cents bigint, reason text, actor_id uuid, details jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.pickup_notify(_user uuid, _body text, _link text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.notifications(user_id, type, category, body, link) VALUES (_user, 'system', 'orders', _body, _link) $$;
