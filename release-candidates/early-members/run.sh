#!/usr/bin/env bash
# Early Member Collection: rehearsal on a throwaway local Postgres built from the structure-only copy of the live database.
# The shared database is never contacted. Builds the Founder records as they run live (the badge list this package replaces
# comes from them), compares that list with the hash read from the live database, applies schema.sql and runs every check.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/early-members" "$W/founder-enrollment" "$W/founder-program" "$W/security-order-addresses"; cp "$HERE"/* "$W/early-members/"; cp "$HERE"/../founder-enrollment/schema.sql "$W/founder-enrollment/"; cp "$HERE"/../founder-program/{schema.sql,fix-01.sql,setup.sql} "$W/founder-program/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/early-members/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=80" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses; F=../founder-program
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f $F/schema.sql; $P -f $F/fix-01.sql; $P -f ../founder-enrollment/schema.sql
$P -c "alter table auth.users add column if not exists email_confirmed_at timestamptz"
LIVE_OK=$([ "$($P -At -c "select 'get_profile_badges ' || md5(pg_get_functiondef('public.get_profile_badges(uuid)'::regprocedure))")" = "$(cat live-hashes.txt)" ] && echo true || echo false)
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname <> 'get_profile_badges' and p.proname not like 'early\_member%'"
TG="select md5(string_agg(c.relname || ':' || t.tgname || ':' || t.tgenabled::text, ',' order by c.relname, t.tgname)) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal and t.tgname not like 'early\_member%'"
FB=$($P -At -c "$FP"); TB=$($P -At -c "$TG"); BADGES_BEFORE=$($P -At -c "select md5(pg_get_functiondef('public.get_profile_badges(uuid)'::regprocedure))")
$P -f schema.sql
FA=$($P -At -c "$FP"); TA=$($P -At -c "$TG")
$P -f $F/setup.sql
$P -c "select ck('the badge list this package replaces is the one running live', $LIVE_OK, true)" >/dev/null
$P -c "select ck('no other function was changed', '$FA'::text, '$FB'::text)" >/dev/null
$P -c "select ck('no existing rule on any table was changed', '$TA'::text, '$TB'::text)" >/dev/null
$P -f scenarios.sql >/dev/null
bash races.sh "$P"
$P -f recovery.sql
$P -c "select mk_user('afteroff', now())" >/dev/null
$P -c "select ck('switched off: no new number is given and every record is kept', coalesce(no_of('afteroff')::text, 'none') || '/' || (select count(*) from early_members) || '/' || (select count(*) > 1000 from early_member_events), 'none/1000/true')" >/dev/null
$P -c "select refused('switched off: members can no longer ask for a number', 'authenticated', 'select public.early_member_check()')" >/dev/null
$P -c "select ck('switched off: badges already given still show', (select count(*) from early_member_badges(array[uid('owner')])), 1::bigint)" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
