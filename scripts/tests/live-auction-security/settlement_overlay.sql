-- Throwaway-database only. Brings the generated fixture closer to the live schema
-- read on Dec 3 2026 (catalog reads only) for the parts the settlement fixes touch.
CREATE TABLE auth.users(id uuid PRIMARY KEY, deleted_at timestamptz, banned_until timestamptz);
CREATE FUNCTION public.is_user_suspended(_u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.security_current_stream_mod(_s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.stream_minutes_ledger(seller_id uuid, minutes int);
CREATE FUNCTION public.add_stream_minutes(_seller uuid, _delta int) RETURNS void LANGUAGE sql SECURITY DEFINER AS
  $$ INSERT INTO public.stream_minutes_ledger VALUES (_seller, _delta) $$;
ALTER TABLE public.audit_logs ADD COLUMN id uuid DEFAULT gen_random_uuid(), ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.orders ADD COLUMN auction_number integer, ADD COLUMN order_number text;
CREATE UNIQUE INDEX orders_order_number_key ON public.orders (order_number);
CREATE INDEX idx_orders_stream_auction_no ON public.orders (stream_id, auction_number) WHERE stream_id IS NOT NULL;
-- live: live_streams.current_bidder_id references profiles with NO ACTION; winner_id, orders.buyer_id and live_bids.bidder_id have no FK.
ALTER TABLE public.live_streams ADD CONSTRAINT live_streams_current_bidder_id_fkey
  FOREIGN KEY (current_bidder_id) REFERENCES public.profiles(id);
GRANT INSERT, UPDATE ON public.orders TO authenticated;
