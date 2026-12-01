#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d)
export PGHOST=$D PGPORT=55439 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55439 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
psql -X -v ON_ERROR_STOP=1 -q -c "CREATE TABLE public.orders(id uuid primary key, amount numeric not null); INSERT INTO public.orders VALUES ('00000000-0000-0000-0000-000000000001',20);"
psql -X -v ON_ERROR_STOP=1 -q -f "$(dirname "$0")/migration.sql"
psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM orders WHERE amount=20 AND delivery_choice IS NULL) THEN RAISE EXCEPTION 'Existing order altered'; END IF;
 UPDATE orders SET delivery_choice='{"optionId":"standard"}'::jsonb;
 IF NOT EXISTS(SELECT 1 FROM orders WHERE delivery_choice->>'optionId'='standard' AND amount=20) THEN RAISE EXCEPTION 'Delivery field readback failed'; END IF;
END $$;
SQL
printf 'PASS: additive delivery field, unchanged order value, JSON readback\n'
