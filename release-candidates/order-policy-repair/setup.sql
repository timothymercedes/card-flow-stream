-- Throwaway database only. No live records or outside service calls.
CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT; GRANT authenticated,anon,service_role TO authenticator;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.role',true) $$;
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon,service_role;
\ir table.sql
CREATE TABLE public.user_roles(user_id uuid, role app_role);
CREATE FUNCTION public.has_role(uuid,app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2) $$;
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT coalesce(current_setting('test.unlocked',true),'')='yes' $$;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL AND coalesce(current_setting('test.suspended',true),'') <> 'yes' $$;
\ir live-functions.sql
CREATE TRIGGER a_orders_seller_outcome_guard BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_seller_outcome_guard();
CREATE TRIGGER trg_orders_guard_payout_fields BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_guard_payout_fields();
CREATE TRIGGER trg_orders_restrict_client_update BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_restrict_client_update();
CREATE TRIGGER orders_shipping_snapshot_locked BEFORE UPDATE OF shipping_settings_snapshot ON orders FOR EACH ROW EXECUTE FUNCTION orders_shipping_snapshot_locked();
CREATE TRIGGER trg_orders_auction_round_guard BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION orders_auction_round_guard();
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
GRANT UPDATE,SELECT ON orders TO authenticated;
REVOKE SELECT ON orders FROM authenticated;
DO $$ DECLARE cols text; BEGIN
 SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attnum>0 AND NOT attisdropped AND attname NOT IN ('ship_name','ship_address','ship_city','ship_zip','label_purchase_started_at');
 EXECUTE 'GRANT SELECT ('||cols||') ON orders TO authenticated';
END $$;
\ir baseline-policies.sql
INSERT INTO orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,payment_status,commission_amount,seller_payout_amount,paid_at,order_number) VALUES
('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Paid marketplace item',10,'Buyer','1 Example St','Buffalo','14201','paid',0.8,9.2,now(),'TEST-PAID'),
('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Unpaid item',10,'Buyer','1 Example St','Buffalo','14201','awaiting_payment',null,null,null,'TEST-UNPAID');
INSERT INTO orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,payment_status,commission_amount,seller_payout_amount,paid_at,order_number) VALUES
('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','Paid item sold by a staff member',10,'Buyer','1 Example St','Buffalo','14201','paid',0.8,9.2,now(),'TEST-STAFF-SELLER'),
('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','Unpaid item bought by a staff member',10,'Staff','1 Example St','Buffalo','14201','awaiting_payment',null,null,null,'TEST-STAFF-BUYER');
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-000000000003','admin');
CREATE TABLE public.results(name text, phase text);
GRANT INSERT ON results TO authenticated,anon;
CREATE FUNCTION public.check_case(_name text,_sql text,_expected text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE n bigint; msg text; state text;
BEGIN
 BEGIN EXECUTE _sql; GET DIAGNOSTICS n=ROW_COUNT;
 EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT,state=RETURNED_SQLSTATE;
 END;
 IF _expected='changed' AND (msg IS NOT NULL OR n<>1) THEN RAISE EXCEPTION 'FAIL %: expected one update, got %, %',_name,n,msg;
 ELSIF _expected='hidden' AND (msg IS NOT NULL OR n<>0) THEN RAISE EXCEPTION 'FAIL %: expected no rows, got %, %',_name,n,msg;
 ELSIF _expected NOT IN ('changed','hidden') AND (msg IS NULL OR position(_expected in msg)=0) THEN RAISE EXCEPTION 'FAIL %: expected %, got %',_name,_expected,msg;
 END IF;
 INSERT INTO results VALUES(_name,current_setting('test.phase')); RAISE NOTICE 'PASS %',_name;
END $$;
