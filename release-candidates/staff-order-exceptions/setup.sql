-- Throwaway database only. No live records, no outside service calls, no real notices.
CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.role',true) $$;
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon,service_role;
\ir table.sql
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role app_role NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.has_role(uuid,app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2) $$;
CREATE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT coalesce(current_setting('test.unlocked',true),'')='yes' $$;
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TABLE public.order_pickup_details(order_id uuid PRIMARY KEY);
CREATE TABLE public.follows(follower_id uuid, followee_id uuid);
CREATE TABLE public.notification_preferences(user_id uuid PRIMARY KEY, push_enabled boolean NOT NULL DEFAULT true, inapp_enabled boolean NOT NULL DEFAULT true, email_enabled boolean NOT NULL DEFAULT true,
  cat_live boolean NOT NULL DEFAULT true, cat_bids boolean NOT NULL DEFAULT true, cat_orders boolean NOT NULL DEFAULT true, cat_social boolean NOT NULL DEFAULT true, cat_seller boolean NOT NULL DEFAULT true, cat_system boolean NOT NULL DEFAULT true,
  quiet_start time, quiet_end time, timezone text NOT NULL DEFAULT 'UTC');
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, type text NOT NULL, body text, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), sender_id uuid, dismissed_at timestamptz);
CREATE TABLE public.admin_action_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, action text NOT NULL, target_table text, target_id uuid, subject_user_id uuid, before_state jsonb, after_state jsonb, reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.order_cancellations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, requested_by uuid NOT NULL, requested_by_role text NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'pending',
  admin_requested boolean NOT NULL DEFAULT false, admin_id uuid, admin_note text, messages jsonb NOT NULL DEFAULT '[]', resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
\ir live-functions.sql
-- The live triggers these steps run under.
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert();
CREATE TRIGGER a_order_cancellations_browser_guard BEFORE INSERT OR UPDATE ON public.order_cancellations FOR EACH ROW EXECUTE FUNCTION order_cancellations_browser_guard();
CREATE TRIGGER trg_update_order_cancellations BEFORE UPDATE ON public.order_cancellations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_orders_set_shipping_due BEFORE INSERT OR UPDATE OF payment_status, paid_at, status ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_set_shipping_due();
GRANT SELECT,INSERT,UPDATE ON public.order_cancellations TO authenticated;
GRANT SELECT (id,buyer_id,seller_id,status) ON public.orders TO authenticated; -- what the live cancellation guard reads as the member
-- People: 01 buyer, 02 seller, 03 administrator who also sells, 0a owner, 0b administrator, 0c support, 0d administrator with system notices off.
INSERT INTO user_roles(user_id,role) VALUES ('00000000-0000-4000-8000-000000000003','admin'),('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin'),('00000000-0000-4000-8000-00000000000c','support'),('00000000-0000-4000-8000-00000000000d','admin');
INSERT INTO notification_preferences(user_id,cat_system) VALUES ('00000000-0000-4000-8000-000000000003',true),('00000000-0000-4000-8000-00000000000a',true),('00000000-0000-4000-8000-00000000000b',true),('00000000-0000-4000-8000-00000000000c',true),('00000000-0000-4000-8000-00000000000d',false),('00000000-0000-4000-8000-000000000001',true),('00000000-0000-4000-8000-000000000002',true);
CREATE FUNCTION public.mk(_n int, _buyer int, _seller int, _pay text, _status text, _due timestamptz, _shipped timestamptz DEFAULT NULL, _listing boolean DEFAULT true) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE _id uuid := ('00000000-0000-4000-8000-0000000001'||lpad(_n::text,2,'0'))::uuid;
BEGIN
  INSERT INTO orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,payment_status,status,paid_at,order_number,shipping_due_at,shipped_at,listing_id)
  VALUES (_id,('00000000-0000-4000-8000-0000000000'||lpad(_buyer::text,2,'0'))::uuid,('00000000-0000-4000-8000-0000000000'||lpad(_seller::text,2,'0'))::uuid,'Fixture item '||_n,10,'Buyer','1 Example St','Buffalo','14201',_pay,_status,
          CASE WHEN _pay IN ('paid','refunded') THEN now() - interval '6 days' END,'TEST-'||_n,_due,_shipped,CASE WHEN _listing THEN gen_random_uuid() END);
  RETURN _id;
END $$;
SELECT mk(1,1,2,'paid','pending',now()-interval '2 hours');                 -- overdue
SELECT mk(2,1,2,'paid','pending',now()+interval '2 days');                  -- still inside its ship-by time
SELECT mk(3,1,2,'paid','pending',now()-interval '2 hours');                 -- Local Pickup
INSERT INTO order_pickup_details VALUES ('00000000-0000-4000-8000-000000000103');
SELECT mk(4,1,2,'awaiting_payment','pending',NULL);                         -- ordinary unpaid order
SELECT mk(5,1,2,'paid','shipped',now()-interval '2 hours',now()-interval '1 day'); -- shipped in time
SELECT mk(6,2,2,'paid','pending',now()-interval '2 hours',NULL,false);      -- test fixture (buyer is the seller, no listing or show)
SELECT mk(7,1,2,'paid','cancelled',now()-interval '5 days');                -- cancelled after payment, not refunded
SELECT mk(8,1,3,'paid','pending',now()-interval '30 hours');                -- overdue, sold by an administrator
SELECT mk(9,1,2,'paid','pending',NULL);                                     -- deadline set by the live rule
UPDATE orders SET shipping_due_at=NULL, paid_at=now() WHERE order_number='TEST-9'; -- paid just now: the live rule sets the ship-by time
SELECT mk(13,1,2,'paid','pending',now()-interval '3 hours');                 -- overdue, later refunded in full while still pending
SELECT mk(14,1,2,'paid','pending',now()-interval '3 hours');                 -- overdue, later refunded in part
SELECT mk(15,1,2,'paid','cancelled',now()-interval '3 hours');               -- Local Pickup order cancelled after payment
INSERT INTO order_pickup_details VALUES ('00000000-0000-4000-8000-000000000115');
SELECT mk(12,1,2,'failed','pending',NULL);                                  -- ordinary failed payment
CREATE TABLE public.results(name text);
CREATE FUNCTION public.ok(_name text, _cond boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', _name; END IF; INSERT INTO results VALUES(_name); RAISE NOTICE 'PASS %', _name; END $$;
CREATE FUNCTION public.refused(_name text, _sql text, _expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text;
BEGIN
  BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; END;
  IF msg IS NULL OR position(_expected in msg) = 0 THEN RAISE EXCEPTION 'FAIL %: expected "%", got %', _name, _expected, coalesce(msg,'no refusal'); END IF;
  PERFORM ok(_name, true);
END $$;
CREATE FUNCTION public.notices(_n int) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM notifications WHERE user_id = ('00000000-0000-4000-8000-0000000000'||lpad(to_hex(_n),2,'0'))::uuid $$;
CREATE FUNCTION public.cases(_n int, _kind text DEFAULT NULL, _open boolean DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN RETURN (SELECT count(*) FROM order_staff_exceptions WHERE order_id = ('00000000-0000-4000-8000-0000000001'||lpad(_n::text,2,'0'))::uuid AND (_kind IS NULL OR kind=_kind) AND (_open IS NULL OR (resolved_at IS NULL) = _open)); END $$;
CREATE FUNCTION public.me(_n int, _unlocked text DEFAULT 'no') RETURNS void LANGUAGE sql AS $$ SELECT set_config('test.uid',('00000000-0000-4000-8000-0000000000'||lpad(to_hex(_n),2,'0')),false), set_config('test.role','authenticated',false), set_config('test.unlocked',_unlocked,false); SELECT $$;
