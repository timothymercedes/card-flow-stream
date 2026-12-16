#!/usr/bin/env bash
# Rehearses the Dec 16 access-audit / staff-seller / production-testing change on a throwaway local Postgres built
# from the structure-only snapshot. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=60" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -f setup.sql
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
HASH="select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('admin_set_verification_status','live_test_account_set')"
sqlcheck "before: the two steps this change replaces are byte-for-byte the ones live today" "$HASH" "$(cat live-hashes.txt)"
FINGER="select md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('admin_set_verification_status','live_test_account_set') and p.proname not like 'staff_access%' and p.proname not like 'production_test%' and p.proname <> 'owner_seller_eligibility_apply' and p.proname not like 't\\_%' and p.proname <> 't'),'')) || md5(coalesce((select string_agg(c.relname || coalesce(c.relacl::text,'') || c.relrowsecurity::text, ',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname not like 'staff_access%' and c.relname not like 'production_test%' and c.relname not like 't\\_%'),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like '%staff_access%' and tgrelid::regclass::text not like '%production_test%'),'')) || md5(coalesce((select string_agg(polrelid::regclass::text || polname || coalesce(pg_get_expr(polqual, polrelid),''), ',' order by polrelid::regclass::text, polname) from pg_policy where polrelid::regclass::text not like '%staff_access%' and polrelid::regclass::text not like '%production_test%'),''))"
ROWS="select md5(coalesce((select string_agg(id::text || coalesce(seller_status,'') || coalesce(verification_status,''), ',' order by id) from public.profiles),'')) || md5(coalesce((select string_agg(id::text || coalesce(payment_status,'') || amount::text, ',' order by id) from public.orders),'')) || md5(coalesce((select string_agg(user_id::text || role::text, ',' order by user_id, role::text) from public.user_roles),'')) || (select count(*) from public.staff_private_access_log) || ':' || (select count(*) from public.live_test_accounts)"
BEFORE=$($P -At -c "$FINGER"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "PASS sql  every other existing step, rule, trigger and table permission is unchanged" || { echo "FAIL existing structure changed"; exit 1; }
sqlcheck "existing members, orders, roles, access log and tester list are untouched" "$ROWS" "$ROWS0"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo "PASS sql  applying the change a second time is harmless"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''), 'session_id', _sid)::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 130), got = _expect);
END $f$;
-- Test helpers (owned by the superuser, so they read past row rules): the open or the latest access of one staff member, and ageing it.
CREATE FUNCTION public.t_open(_staff uuid) RETURNS SETOF public.staff_access_sessions LANGUAGE sql SECURITY DEFINER AS $f$ SELECT * FROM public.staff_access_sessions WHERE staff_id = _staff AND outcome = 'granted' AND ended_at IS NULL ORDER BY granted_at DESC LIMIT 1 $f$;
CREATE FUNCTION public.t_last(_staff uuid) RETURNS SETOF public.staff_access_sessions LANGUAGE sql SECURITY DEFINER AS $f$ SELECT * FROM public.staff_access_sessions WHERE staff_id = _staff AND outcome = 'granted' ORDER BY granted_at DESC, id DESC LIMIT 1 $f$;
CREATE FUNCTION public.t_age(_staff uuid, _minutes int) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $f$ BEGIN UPDATE public.staff_access_sessions SET last_activity_at = now() - make_interval(mins => _minutes) WHERE staff_id = _staff AND outcome = 'granted' AND ended_at IS NULL; RETURN 'ok'; END $f$;
SQL
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from public.t_results order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
echo "PASS $($P -At -c 'select count(*) from public.t_results') exact database assertions"
# Simultaneous requests: 12 payments of $30 arrive together for one tester with $100 a day. Exactly three may pass.
$P -v ON_ERROR_STOP=1 -c "set session_replication_role = replica; insert into public.orders (id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status) select ('0e000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'a2000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a', 'Race item', 20, 'T', '1 Main', 'NYC', '10001', 'pending', 'awaiting_payment' from generate_series(1, 12) n; insert into public.live_test_accounts(user_id, added_by) values ('a2000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a'); update public.production_test_settings set enabled = true, overall_budget_cents = 30000;"
for n in $(seq -w 1 12); do
  $P -At -c "select public.production_test_reserve('a2000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a', 'marketplace', ARRAY['0e000000-0000-4000-8000-0000000000$n']::uuid[], 2000, 3000, 'race-$n')->>'ok'" > "$D/race-$n" &
done
wait
OKS=$(cat "$D"/race-* | grep -c true || true)
[ "$OKS" = "3" ] && echo "PASS race 12 simultaneous \$30 payments against a \$100 daily limit: exactly 3 let through" || { echo "FAIL race let $OKS through"; exit 1; }
sqlcheck "race: recorded total never passes the daily limit" "select sum(total_cents)::text from public.production_test_reservations where buyer_id = 'a2000000-0000-4000-8000-0000000000a2' and released_at is null" "9000"
# Switch-off keeps every record and closes the new entry points; undoing the two replaced steps restores exactly what ran before.
N1=$($P -At -c "select (select count(*) from public.staff_access_sessions) || ':' || (select count(*) from public.production_test_reservations) || ':' || (select count(*) from public.production_test_settings_history)")
$P -v ON_ERROR_STOP=1 --single-transaction -f recovery.sql
sqlcheck "switch-off: no record removed" "select (select count(*) from public.staff_access_sessions) || ':' || (select count(*) from public.production_test_reservations) || ':' || (select count(*) from public.production_test_settings_history)" "$N1"
sqlcheck "switch-off: production testing is off and staff can no longer open restricted sections" "select (select enabled from public.production_test_settings)::text || has_function_privilege('authenticated', 'public.staff_access_open(text,uuid,text,text)', 'EXECUTE')::text || has_function_privilege('authenticated', 'public.production_test_update(boolean,integer,integer,integer,integer,text)', 'EXECUTE')::text" "falsefalsefalse"
$P -v ON_ERROR_STOP=1 --single-transaction -f recovery-undo.sql
sqlcheck "switched back on: entry points return, production testing stays off until the Owner switches it on" "select (select enabled from public.production_test_settings)::text || has_function_privilege('authenticated', 'public.staff_access_open(text,uuid,text,text)', 'EXECUTE')::text" "falsetrue"
$P -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
sqlcheck "undo of the two replaced steps: byte-for-byte what is live today" "$HASH" "$(cat live-hashes.txt)"
sqlcheck "undo: no record removed" "select (select count(*) from public.staff_access_sessions) || ':' || (select count(*) from public.production_test_reservations) || ':' || (select count(*) from public.production_test_settings_history)" "$N1"
echo "ALL PASS"
