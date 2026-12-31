#!/usr/bin/env bash
set -euo pipefail
# This runner is exclusively for the isolated draft, never a hosted database.
test "$(psql -Atc 'SELECT inet_server_addr()')" = '127.0.0.1'
test -n "$SUPABASE_SERVICE_ROLE_KEY"
test -n "$PAYMENTS_SANDBOX_WEBHOOK_SECRET"
cleanup() {
  python3 scripts/cleanup-marketplace-accounting.py
}
trap cleanup EXIT
# The made-up rows below are data for scripts/isolated-verification/accounting_fixtures.py, which loads them through
# the draft's own trusted data address (today's order rules refuse a plain database insert).
: <<'SQL'
INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new,raw_app_meta_data,raw_user_meta_data) VALUES
('aaaa1122-1111-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','accounting-buyer@example.com',extensions.crypt('DraftOnly-Accounting-2026!',extensions.gen_salt('bf')),now(),now(),now(),'','','','','{"provider":"email","providers":["email"]}','{"username":"accounting_buyer"}'),
('aaaa1122-1111-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','accounting-seller@example.com',extensions.crypt('DraftOnly-Accounting-2026!',extensions.gen_salt('bf')),now(),now(),now(),'','','','','{"provider":"email","providers":["email"]}','{"username":"accounting_seller","is_seller":true}');
INSERT INTO auth.identities(id,user_id,provider,provider_id,identity_data,created_at,updated_at) VALUES
(gen_random_uuid(),'aaaa1122-1111-4000-8000-000000000001','email','aaaa1122-1111-4000-8000-000000000001','{"sub":"aaaa1122-1111-4000-8000-000000000001","email":"accounting-buyer@example.com"}',now(),now()),
(gen_random_uuid(),'aaaa1122-1111-4000-8000-000000000002','email','aaaa1122-1111-4000-8000-000000000002','{"sub":"aaaa1122-1111-4000-8000-000000000002","email":"accounting-seller@example.com"}',now(),now());
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,shipping_amount,ship_name,ship_address,ship_city,ship_state,ship_zip,commission_amount,seller_payout_amount,tax_cents,tax_jurisdiction,tax_provider,platform_fee_cents,buyer_processing_fee_cents,processing_fee_cents,final_charged_total_cents,payment_status,paid_at,stripe_payment_intent_id) VALUES
('aaaa1122-0000-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated accounting primary',24.99,5,'Example Buyer','1 Example Way','Columbus','OH','43215',1,18.99,144,'US-OH','state_table',0,110,110,2753,'awaiting_payment',NULL,NULL),
('aaaa1122-0000-4000-8000-000000000002','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated control',24.99,5,'Example Buyer','1 Example Way','Columbus','OH','43215',1,18.99,144,'US-OH','state_table',0,110,110,2753,'awaiting_payment',NULL,NULL),
('aaaa1122-0000-4000-8000-000000000003','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated write failure',24.99,5,'Example Buyer','1 Example Way','Columbus','OH','43215',1,18.99,144,'US-OH','state_table',0,110,110,2753,'awaiting_payment',NULL,NULL),
('aaaa1122-0000-4000-8000-000000000004','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated legacy recovery',24.99,5,'Example Buyer','1 Example Way','Columbus','OH','43215',1,18.99,144,'US-OH','state_table',0,110,110,2753,'paid',now(),'pi_isolated_accounting_legacy'),
('aaaa1122-0000-4000-8000-000000000005','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated grouped first',10,0,'Example Buyer','1 Example Way','Miami','FL','33101',0.50,9.50,0,'US-FL','state_table',123,95,95,1218,'awaiting_payment',NULL,NULL),
('aaaa1122-0000-4000-8000-000000000006','aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','Isolated grouped second',10,0,'Example Buyer','1 Example Way','Miami','FL','33101',0.50,9.50,0,'US-FL','state_table',0,0,0,1000,'awaiting_payment',NULL,NULL);
INSERT INTO public.platform_revenue(kind,amount_cents,buyer_id,seller_id,order_id,stripe_payment_intent_id,stripe_event_id) VALUES
('adjustment',7,'aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','aaaa1122-0000-4000-8000-000000000002',NULL,'evt_isolated_accounting_sentinel'),
('adjustment',1,'aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','aaaa1122-0000-4000-8000-000000000002',NULL,'marketplace:pi_isolated_accounting_failure:sales_tax_collected:aaaa1122-0000-4000-8000-000000000003'),
('marketplace_commission',100,'aaaa1122-1111-4000-8000-000000000001','aaaa1122-1111-4000-8000-000000000002','aaaa1122-0000-4000-8000-000000000004','pi_isolated_accounting_legacy','evt_isolated_accounting_legacy:commission:aaaa1122-0000-4000-8000-000000000004');
INSERT INTO public.processed_webhook_events(provider,event_id,event_type) VALUES('stripe','evt_isolated_accounting_legacy','payment_intent.succeeded');
SQL
python3 scripts/isolated-verification/accounting_fixtures.py
RUN_ISOLATED_FULFILLMENT=1 bunx vitest run src/lib/stripeFulfillment.isolated.test.ts
