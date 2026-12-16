#!/usr/bin/env bash
# Founder Program: full rehearsal on a throwaway local Postgres built from the structure-only copy of the live database.
# The shared database is never contacted. Applies schema.sql + fix-01.sql (the same bytes as migrations 0204 and 0205), then runs
# every scenario, including 1,100 simultaneous joins and four other races.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/founder-program" "$W/security-order-addresses"; cp "$HERE"/*.sql "$HERE"/*.sh "$W/founder-program/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/founder-program/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=60" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
ORDERS="select md5(string_agg(t.tgname::text || ':' || t.tgenabled::text, ',' order by t.tgname)) from pg_trigger t where t.tgrelid = 'public.orders'::regclass and not t.tgisinternal and t.tgname <> 'zzzzz_founder_order_event'"
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname not like 'founder%' and p.proname <> 'get_profile_badges'"
OB=$($P -At -c "$ORDERS"); FB=$($P -At -c "$FP")
$P -f schema.sql; $P -f fix-01.sql
OA=$($P -At -c "$ORDERS"); FA=$($P -At -c "$FP")
$P -f setup.sql
$P -c "select ck('no existing order rule was changed by the package', '$OA'::text, '$OB'::text)" >/dev/null
$P -c "select ck('no existing function was changed, except the profile badge source', '$FA'::text, '$FB'::text)" >/dev/null
$P -f scenarios-01-open.sql >/dev/null
bash races.sh "$P" "$D"
$P -f scenarios-02-sales.sql >/dev/null
$P -f scenarios-03-company.sql >/dev/null
bash races2.sh "$P" "$D"
$P -f scenarios-04-months.sql >/dev/null
$P -f recovery.sql
$P -c "select ck('switched off: a new sale by a referred seller records nothing', (select count(*) from founder_sale_allocations where order_id = mk_order(uid('p1'), uid('s1'), 100, 5.00, et('2031-04-01 10:00'))), 0::bigint)" >/dev/null
$P -c "select ck('switched off: joining and referrals are refused', (founder_join(uid('early'), keys('early'), '{}', 2, '{}', et('2031-04-01 10:00'))->>'reason') || '/' || (founder_attribute(uid('early'), code(1), keys('early'), '{}', et('2031-04-01 10:00'))->>'reason'), 'closed/closed')" >/dev/null
$P -c "select ck('switched off: every founder, referral, sale and ledger line is kept and the books still agree', (select count(*) from founders) || '/' || (founder_integrity()->>'balanced'), '1000/true')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
