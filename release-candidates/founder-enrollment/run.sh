#!/usr/bin/env bash
# Founder enrollment: rehearsal on a throwaway local Postgres built from the structure-only copy of the live database.
# The shared database is never contacted. Applies the Founder Program as recorded (0239 + 0240), checks the functions this
# package replaces against hashes read from the live database, then applies schema.sql and runs every scenario and race.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/founder-enrollment" "$W/founder-program" "$W/security-order-addresses"; cp "$HERE"/* "$W/founder-enrollment/"; cp "$HERE"/../founder-program/{schema.sql,fix-01.sql,setup.sql} "$W/founder-program/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/founder-enrollment/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=60" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses; F=../founder-program
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f $F/schema.sql; $P -f $F/fix-01.sql
# As on the live site: the notifications table refuses unknown types.
$P -c "DO \$d\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END \$d\$"
H="select string_agg(p.proname || ' ' || md5(pg_get_functiondef(p.oid)), E'\n' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('founder_can_earn','founder_integrity','founder_reconcile_sale','founder_tier','get_profile_badges')"
LIVE_OK=$([ "$($P -At -c "$H")" = "$(cat live-hashes.txt)" ] && echo true || echo false)
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname not in ('founder_can_earn','founder_integrity','founder_reconcile_sale','founder_tier','get_profile_badges','founder_join') and p.proname not in ('founder_cap_cents','founder_owner_fields_guard','founder_keep_application','founder_tell_owners','founder_tell_member','founder_enroll','founder_apply','founder_withdraw_application','founder_decide_application','founder_invite','founder_answer_invite','founder_owner_manage','founder_set_enrollment')"
ORDERS="select md5(string_agg(t.tgname::text || ':' || t.tgenabled::text, ',' order by t.tgname)) from pg_trigger t where t.tgrelid = 'public.orders'::regclass and not t.tgisinternal"
FB=$($P -At -c "$FP"); OB=$($P -At -c "$ORDERS"); SW=$($P -At -c "select md5(to_jsonb(s)::text) from (select enrollment_open, referrals_enabled, earnings_enabled, payouts_enabled, spins_enabled, monthly_cap_cents from founder_program_settings) s")
$P -f schema.sql
FA=$($P -At -c "$FP"); OA=$($P -At -c "$ORDERS"); SA=$($P -At -c "select md5(to_jsonb(s)::text) from (select enrollment_open, referrals_enabled, earnings_enabled, payouts_enabled, spins_enabled, monthly_cap_cents from founder_program_settings) s")
$P -f $F/setup.sql
$P -c "select ck('the functions this package replaces are the ones running live', $LIVE_OK, true)" >/dev/null
$P -c "select ck('no other function was changed', '$FA'::text, '$FB'::text)" >/dev/null
$P -c "select ck('no order rule was changed', '$OA'::text, '$OB'::text)" >/dev/null
$P -c "select ck('every program switch and the program limit kept its value', '$SA'::text, '$SW'::text)" >/dev/null
$P -c "select ck('the enrollment limit starts at 1,000 and no budget is set', (select enrollment_limit || '/' || coalesce(monthly_budget_cents::text, 'none') from founder_program_settings), '1000/none')" >/dev/null
$P -f scenarios.sql >/dev/null
bash races.sh "$P" "$D"
$P -f recovery.sql
$P -c "select ck('switched off: applying is closed and every record is kept', (founder_join(uid('p1'), '{}', '{}', null)->>'reason') || '/' || (select enrollment_open from founder_program_settings) || '/' || (select count(*) > 20 from founders) || '/' || (select count(*) > 60 from founder_applications), 'approval_required/false/true/true')" >/dev/null
$P -c "select refused('switched off: the server can no longer take applications', 'service_role', format('select public.founder_apply(%L, ''{}'', ''{}'', null, null)', uid('p2')))" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
