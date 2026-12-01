CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('test.uid',true),'')::uuid $$;
CREATE TABLE profiles(id uuid PRIMARY KEY);
CREATE TABLE orders(id uuid PRIMARY KEY,seller_id uuid,buyer_id uuid,stripe_payment_intent_id text,ship_address text,ship_city text,ship_state text,ship_zip text,ship_country text,
 payment_status text DEFAULT 'paid',shipping_amount numeric DEFAULT 0,is_giveaway boolean DEFAULT false,seller_payout_amount numeric DEFAULT 10,
 refunded_amount numeric DEFAULT 0,carrier_delivered_at timestamptz,payout_eligible_at timestamptz,payout_paid_at timestamptz,payout_paid_amount_cents bigint DEFAULT 0,title text DEFAULT 'Test card',block_reason text);
CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,type text,body text,link text);
CREATE TABLE account_holds(user_id uuid,status text);
CREATE TABLE payout_locks(user_id uuid,released_at timestamptz);
CREATE TABLE payout_requests(user_id uuid,status text);
CREATE TABLE seller_trust(user_id uuid,frozen boolean);
CREATE TABLE payout_ledger_events(seller_id uuid,order_id uuid,event text,amount_cents bigint,reason text,details jsonb);
CREATE FUNCTION seller_release_pct(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 10 $$;
CREATE FUNCTION order_payout_block_reason(uuid) RETURNS text LANGUAGE sql AS $$ SELECT block_reason FROM orders WHERE id=$1 $$;
INSERT INTO profiles VALUES('00000000-0000-0000-0000-000000000010'),('00000000-0000-0000-0000-000000000011');
INSERT INTO orders(id,seller_id,buyer_id,stripe_payment_intent_id,ship_address,ship_city,ship_state,ship_zip,ship_country,shipping_amount,payout_paid_amount_cents) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_original','123 Test','NY','NY','10001','US',.8,1000);
INSERT INTO orders(id,seller_id,buyer_id,stripe_payment_intent_id,carrier_delivered_at,payout_eligible_at) VALUES
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_future',now()-interval '1 day',now()-interval '1 hour');
INSERT INTO orders(id,seller_id,buyer_id,stripe_payment_intent_id,carrier_delivered_at,payout_eligible_at,block_reason) VALUES
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_reserved',now(),now()+interval '1 hour',null),
 ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_dispute',now()-interval '1 day',now()-interval '1 hour','dispute_open');
