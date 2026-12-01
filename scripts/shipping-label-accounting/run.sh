#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL
D=$(mktemp -d)
export PGHOST=$D PGPORT=55440 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55440 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.orders(id uuid primary key,seller_id uuid,buyer_id uuid,stripe_payment_intent_id text,
 ship_address text,ship_city text,ship_state text,ship_zip text,ship_country text,payment_status text,shipping_amount numeric,is_giveaway boolean default false,seller_payout_amount numeric);
INSERT INTO orders VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_shared','123 Test','NY','NY','10001','US','paid',.8,false,10),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_shared','123 Test','NY','NY','10001','US','paid',0,false,10),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','pi_test_free','123 Test','NY','NY','10001','US','paid',0,false,10);
SQL
psql -X -v ON_ERROR_STOP=1 -q -f release-candidates/shipping-label-accounting/recording.review.sql
psql -X -v ON_ERROR_STOP=1 -q -f scripts/shipping-label-accounting/scenarios.sql
