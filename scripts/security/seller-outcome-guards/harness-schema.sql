-- Isolated stubs shaped like the production objects the candidate touches (from read-only metadata).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL, seller_id uuid NOT NULL, title text,
  status text NOT NULL DEFAULT 'pending', payment_status text DEFAULT 'paid', tracking_number text, carrier text,
  shipped_at timestamptz, delivered_at timestamptz, shipping_status text DEFAULT 'pending_shipment', first_scan_at timestamptz,
  lost_marked_at timestamptz, carrier_delivered_at timestamptz, buyer_received_at timestamptz, envelope_mailed_at timestamptz,
  refunded_at timestamptz, refunded_amount numeric, refunded_tax_cents integer, shipment_verification_code text, admin_note text);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated; GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY p_read ON public.orders FOR SELECT TO authenticated USING (auth.uid() IN (buyer_id, seller_id) OR auth.uid() = '99999999-9999-9999-9999-999999999999');
CREATE POLICY p_seller ON public.orders FOR UPDATE TO authenticated USING (auth.uid() = seller_id);
CREATE POLICY p_admin ON public.orders FOR UPDATE TO authenticated USING (auth.uid() = '99999999-9999-9999-9999-999999999999');
-- Trusted paths (mirror production: SECURITY DEFINER, owned by the table owner).
CREATE FUNCTION public.set_order_shipping_status(_order uuid, _status text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.orders SET shipping_status=_status, status=CASE WHEN _status='delivered' THEN 'delivered' ELSE status END,
    delivered_at=CASE WHEN _status='delivered' THEN now() ELSE delivered_at END, carrier_delivered_at=CASE WHEN _status='delivered' THEN now() ELSE carrier_delivered_at END WHERE id=_order $$;
CREATE FUNCTION public.confirm_envelope_received(_order uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.orders SET buyer_received_at=now(), delivered_at=now(), status='delivered', shipping_status='delivered' WHERE id=_order AND buyer_id=auth.uid() $$;
REVOKE ALL ON FUNCTION public.set_order_shipping_status(uuid,text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.set_order_shipping_status(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_envelope_received(uuid) TO authenticated;

CREATE TABLE public.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text, price numeric, buy_now_price numeric,
  is_auction boolean DEFAULT false, starting_bid numeric, current_bid numeric, top_bidder_id uuid, auction_status text NOT NULL DEFAULT 'active',
  quantity integer NOT NULL DEFAULT 1, sold_count integer NOT NULL DEFAULT 0, closed_at timestamptz, closed_by text, closed_winner_id uuid,
  expires_at timestamptz DEFAULT now() + interval '30 days');
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listings TO authenticated; GRANT ALL ON public.listings TO service_role;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY l_read ON public.listings FOR SELECT USING (true);
CREATE POLICY l_ins ON public.listings FOR INSERT WITH CHECK (auth.uid() = seller_id);
CREATE POLICY l_upd ON public.listings FOR UPDATE USING (auth.uid() = seller_id);
CREATE TABLE public.listing_bids (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL, user_id uuid NOT NULL, amount numeric NOT NULL, hidden_from uuid);
GRANT SELECT, INSERT ON public.listing_bids TO authenticated; GRANT ALL ON public.listing_bids TO service_role;
ALTER TABLE public.listing_bids ENABLE ROW LEVEL SECURITY;
-- Mirrors "visible unless blocked": a seller who blocked the bidder cannot see the bid.
CREATE POLICY b_read ON public.listing_bids FOR SELECT USING (hidden_from IS DISTINCT FROM auth.uid());
CREATE FUNCTION public.place_listing_bid(_listing uuid, _amount numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN INSERT INTO public.listing_bids(listing_id,user_id,amount) VALUES (_listing, auth.uid(), _amount);
  UPDATE public.listings SET current_bid=_amount, top_bidder_id=auth.uid() WHERE id=_listing; END $$;
CREATE FUNCTION public.settle_paid_order(_listing uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.listings SET sold_count=sold_count+1, closed_at=now(), closed_by='sale', auction_status='sold' WHERE id=_listing $$;
GRANT EXECUTE ON FUNCTION public.place_listing_bid(uuid,numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.settle_paid_order(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.settle_paid_order(uuid) TO service_role;
