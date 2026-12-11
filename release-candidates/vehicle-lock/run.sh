#!/usr/bin/env bash
# Temporary Automotive Vehicle Lock: rehearsal on a throwaway local Postgres built from the structure-only
# copy of the live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/vehicle-lock" "$W/security-order-addresses"; cp "$HERE"/*.sql "$HERE"/cases.tsv "$HERE/run.sh" "$W/vehicle-lock/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/vehicle-lock/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$Q -c "create table if not exists public.listing_boosts (id uuid primary key default gen_random_uuid(), listing_id uuid not null, seller_id uuid not null, kind text not null, package_key text, hours integer not null, amount_cents integer not null default 0, weight integer not null default 1, status text not null default 'active', environment text not null default 'sandbox', starts_at timestamptz not null, ends_at timestamptz not null, created_at timestamptz not null default now()); grant all on public.listing_boosts to anon, authenticated, service_role"
$P -f setup.sql
FP="select md5(string_agg(c.relname || ':' || a.attname || ':' || a.atttypid::regtype::text, ',' order by c.relname, a.attnum)) || ' ' || (select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(vehicle_|owner_vehicle_|owner_set_vehicle_|listing_reads_as_vehicle|t\$)') from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and c.relname !~ '^(vehicle_marketplace_|t_results)'"
BEFORE=$($P -At -c "$FP")
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok) values ('the package applies twice without error', true)"
AFTER=$($P -At -c "$FP")
$P -c "insert into t_results(name, ok, got) values ('no existing column or function was changed by the package', '$BEFORE' = '$AFTER', '$AFTER')"
$P -c "alter table public.orders enable trigger a00_vehicle_lock"
$P -f scenarios.sql >/dev/null
$P -f recovery.sql
$P -f scenarios-recovery.sql >/dev/null
$P -f recovery-undo.sql; $P -c "alter table public.orders disable trigger user; alter table public.orders enable trigger a00_vehicle_lock"
$P -c "select t('guards restored: a car listing is refused again', '00000000-0000-0000-0000-000000000011', \$\$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Family car','automotive','{\"type\":\"Cars & SUVs\"}',9000) returning 'ok'\$\$, '%VEHICLE_SALES_COMING_SOON%')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
