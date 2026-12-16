#!/usr/bin/env bash
# Customize PullBid Live: rehearsal on a throwaway local Postgres built from the structure-only copy of the live database.
# The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/site-content" "$W/founder-program" "$W/security-order-addresses"; cp "$HERE"/* "$W/site-content/"; cp "$HERE"/../founder-program/setup.sql "$W/founder-program/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/site-content/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=80" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname not like 'site\_content%'"
TG="select md5(string_agg(c.relname || ':' || t.tgname || ':' || t.tgenabled::text, ',' order by c.relname, t.tgname)) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal and t.tgname not like 'site\_content%'"
FB=$($P -At -c "$FP"); TB=$($P -At -c "$TG")
$P -f schema.sql
FA=$($P -At -c "$FP"); TA=$($P -At -c "$TG")
# fixtures (only the helpers this package needs; the Founder fixtures in the same file are skipped when their tables are absent)
$Q -f ../founder-program/setup.sql >/dev/null 2>&1 || true
$P -c "grant select on public.t_users to anon, authenticated, service_role"
$P -c "select ck('no existing function was changed', '$FA'::text, '$FB'::text)" >/dev/null
$P -c "select ck('no existing rule on any table was changed', '$TA'::text, '$TB'::text)" >/dev/null
$P -f scenarios.sql >/dev/null
bash races.sh "$P"
$P -f recovery.sql
$P -c "select refused('switched off: nothing can be published', 'service_role', format('select public.site_content_publish(%L, ''{\"a\":1}'')', uid('owner')))" >/dev/null
$P -c "select ck('switched off: visitors still read the published content and every version is kept', (public.site_content_public()->>'version') || '/' || (select count(*) from site_content_versions), '23/23')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
