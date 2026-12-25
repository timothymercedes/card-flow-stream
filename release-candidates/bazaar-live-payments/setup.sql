-- Rehearsal base, on a throwaway local database only. Brings the structure snapshot up to what is live today for the
-- parts this change touches, with invented accounts and catalog.
-- New tables and functions get the same default grants the hosted database gives, so a missing REVOKE would show.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
-- The live rule this change widens (the snapshot carries tables without their checks).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bazaar_orders_environment_check') THEN
    ALTER TABLE public.bazaar_orders ADD CONSTRAINT bazaar_orders_environment_check CHECK (environment = 'sandbox');
  END IF;
END $$;

-- Live state read Dec 25 2026: row security is on for PB Bazaar orders and members hold one rule, to read their own.
ALTER TABLE public.bazaar_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Buyer or admin reads bazaar orders" ON public.bazaar_orders;
CREATE POLICY "Buyer or admin reads bazaar orders" ON public.bazaar_orders FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));

-- Stand-in for the live personal staff code check (staff_code_unlocked, not in the snapshot): unlocked means a row here.
CREATE TABLE public.rehearsal_unlocked(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.rehearsal_unlocked u WHERE u.user_id = auth.uid()) $$;
INSERT INTO public.rehearsal_unlocked VALUES ('00000000-0000-0000-0000-00000000000a');

CREATE FUNCTION public.c(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 150), got LIKE _expect);
END $f$;

SET session_replication_role = replica;
INSERT INTO auth.users(id, email) VALUES
 ('00000000-0000-0000-0000-00000000000a','owner@example.test'), ('00000000-0000-0000-0000-00000000000b','admin@example.test'),
 ('00000000-0000-0000-0000-000000000005','store@example.test'), ('00000000-0000-0000-0000-000000000006','buyer@example.test');
INSERT INTO public.user_roles(user_id, role) VALUES
 ('00000000-0000-0000-0000-00000000000a','owner'), ('00000000-0000-0000-0000-00000000000b','admin');
INSERT INTO public.bazaar_stores(id,slug,name,owner_id,status) VALUES
 ('00000000-0000-0000-0000-000000000100','pb-bazaar-direct','PB Bazaar Direct','00000000-0000-0000-0000-000000000005','active');
INSERT INTO public.bazaar_products(id,store_id,title,department,condition,status) VALUES
 ('00000000-0000-0000-0000-000000000110','00000000-0000-0000-0000-000000000100','Desk Lamp','home','new','published'),
 ('00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000100','Hidden Test Lamp','home','new','private_test');
INSERT INTO public.bazaar_product_variants(id,product_id,sku,price_cents,quantity) VALUES
 ('00000000-0000-0000-0000-000000000120','00000000-0000-0000-0000-000000000110','LAMP-BLUE',2500,20),
 ('00000000-0000-0000-0000-000000000121','00000000-0000-0000-0000-000000000111','LAMP-TEST',1000,20);
-- One existing test order (as live has today) and one paid Marketplace order shipped to New York.
INSERT INTO public.bazaar_orders(id,order_number,buyer_id,store_id,source,status,environment,currency,subtotal_cents,tax_cents,total_cents,tax_calculation_status,tax_provider,tax_jurisdiction,tax_state,shipping_region,shipping_country,paid_at) VALUES
 ('00000000-0000-0000-0000-000000008001','BZ-TEST-001','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','cart','awaiting_fulfillment_approval','sandbox','usd',9900,792,10692,'quoted_verified','stripe_tax','US-NY-10001','NY','NY','US',now());
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country,payment_status,paid_at,tax_cents) VALUES
 ('00000000-0000-0000-0000-000000009001','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','Marketplace card',25.00,'Buyer','1 Main St','New York','NY','10001','US','paid',now(),200);
RESET session_replication_role;
