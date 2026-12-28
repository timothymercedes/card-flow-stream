-- Isolated stand-ins extending the existing payout-full-release rehearsal. No customer rows.
ALTER TABLE public.orders ADD COLUMN buyer_id uuid, ADD COLUMN amount numeric DEFAULT 2,
 ADD COLUMN commission_rate numeric DEFAULT 0.05, ADD COLUMN shipping_amount numeric DEFAULT 0, ADD COLUMN carrier text,
 ADD COLUMN shipping_due_at timestamptz, ADD COLUMN tracking_number text, ADD COLUMN label_transaction_id text,
 ADD COLUMN buyer_received_at timestamptz, ADD COLUMN shipped_at timestamptz, ADD COLUMN delivered_at timestamptz,
 ADD COLUMN payout_paid_at timestamptz;
CREATE TABLE public.payout_locks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,user_id uuid,amount_cents bigint,reason text,created_at timestamptz DEFAULT now(),released_at timestamptz,notes text);
CREATE TABLE public.shipment_events(order_id uuid,shipping_status text,source text,message text);
CREATE TABLE public.payout_ledger_events(seller_id uuid,order_id uuid,event text,amount_cents bigint,reason text,details jsonb);
CREATE FUNCTION public.screen_new_seller_delivery(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
GRANT SELECT,UPDATE ON public.orders TO authenticated;
-- This is the live order trigger shape. The current security guards are outside this small lifecycle rehearsal.
