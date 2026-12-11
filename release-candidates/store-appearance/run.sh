#!/usr/bin/env bash
# Storefront appearance: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/store-appearance" "$W/security-order-addresses"; cp "$HERE"/*.sql "$HERE/run.sh" "$W/store-appearance/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/store-appearance/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f setup.sql
FP="select md5(string_agg(c.relname || ':' || a.attname || ':' || a.atttypid::regtype::text, ',' order by c.relname, a.attnum)) || ' ' || (select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(store_appearance_|t\$)') from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and c.relname !~ '^(store_appearance|t_results)'"
ROWS="select md5(string_agg(id::text || coalesce(username,'') || coalesce(seller_status,''), ',' order by id)) from public.profiles"
BEFORE=$($P -At -c "$FP"); RB=$($P -At -c "$ROWS")
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok) values ('the package applies twice without error', true)"
AFTER=$($P -At -c "$FP")
$P -c "insert into t_results(name, ok, got) values ('no existing column or function was changed by the package', '$BEFORE' = '$AFTER', '$AFTER')"
$P -f scenarios.sql >/dev/null
RA=$($P -At -c "$ROWS")
$P -c "insert into t_results(name, ok, got) values ('no store profile was changed by saving or publishing', '$RB' = '$RA', '$RA')"
$P -f recovery.sql
$P -f scenarios-recovery.sql >/dev/null
$P -f recovery-undo.sql
$P -c "select t('switched back on: visitors see the saved look again', 'anon', \$\$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'\$\$, 'minimal')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
