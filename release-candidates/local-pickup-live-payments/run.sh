#!/usr/bin/env bash
# Disposable local rehearsal only; never contacts the shared database.
# Base: the Local Pickup rules as rehearsed (local-pickup + local-pickup-protection + Dec 12 corrections), with the
# payment steps and the database-kind check brought to today's live text and proven by hash.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$ROOT/release-candidates/local-pickup" "$ROOT/release-candidates/local-pickup-protection" "$W/release-candidates/"
  cp -r "$ROOT/scripts/payout-isolated" "$ROOT/scripts/envelope-release" "$W/scripts/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/$NAME/run.sh"
fi
for d in /nix/store/*-postgresql-1[5-9]*/bin; do [ -x "$d/initdb" ] && { export PATH="$d:$PATH"; break; }; done
ME="$HERE"; cd "$HERE/../local-pickup-protection"; HERE="$PWD"; S=../../scripts
D=$(mktemp -d); export PGHOST=$D PGPORT=55474 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55474 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@" 2>&1 | { grep -v "NOTICE:" || true; }; }
# The same base steps the Local Pickup rehearsal uses, taken from its run.sh so both stay in step.
sed -n '/^q -f \$S\/payout-isolated\/harness.sql/,/^q -f ..\/local-pickup\/schema.sql/p' run.sh > "$D/base.sh"
. "$D/base.sh"
q -f schema.sql >/dev/null
q -f compat-dec12.sql >/dev/null
cd "$ME"
q -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role"
q -f base-live-functions.sql
q -f setup.sql >/dev/null
P="psql -X -q"
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }
HASH="select string_agg(proname||' '||md5(prosrc), E'\n' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('pickup_checkout_open','pickup_checkout_paid','pickup_identity_reason','pickup_identity_valid','pickup_identity_verified','pickup_test_database_allowed')"
sqlcheck "before: the two payment steps this replaces, and the ID and database-kind checks it relies on, are byte-for-byte the ones live today" "$HASH" "$(cat live-hashes.txt)"
# fp <functions left out> <triggers left out> <tables left out>
fp() { echo "select md5(coalesce(string_agg(x, ',' order by x),'')) from (
  select 'f:'||p.oid::regprocedure::text||md5(prosrc)||coalesce(proacl::text,'')||prosecdef::text x from pg_proc p where pronamespace='public'::regnamespace and proname not in ($1)
  union all select 't:'||tgrelid::regclass::text||tgname||tgenabled::text from pg_trigger where not tgisinternal and tgname not in ($2)
  union all select 'r:'||relname||coalesce(relacl::text,'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname not in ($3)
  union all select 'c:'||table_name||'.'||column_name||data_type||coalesce(column_default,'') from information_schema.columns where table_schema='public' and table_name not in ($3)
  union all select 'k:'||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and coalesce((select relname::text from pg_class where oid=conrelid),'') not in ($3)
  union all select 'p:'||polname||polrelid::regclass::text||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy) q"; }
NEWF="'pickup_payment_release_history_locked','pickup_live_payments_enabled','pickup_paid_id_checks_enabled','owner_pickup_payment_release','owner_set_pickup_release','owner_set_pickup_id_check_limit','pickup_identity_check_kind_allowed','pickup_identity_check_start','pickup_identity_check_attach','pickup_identity_check_finish','pickup_checkouts_environment_guard','pickup_checkout_open','pickup_checkout_paid'"
NEWT="'pickup_payment_release_history_locked','pickup_checkouts_environment_guard'"
NEWR="'pickup_payment_release','pickup_payment_release_history','pickup_identity_checks'"
ROWS="select concat_ws('/', (select count(*) from public.orders), (select count(*) from public.pickup_checkouts), (select md5(string_agg(p::text, ',' order by p.id)) from public.profiles p), (select md5(s::text) from public.pickup_protection_settings s), (select count(*) from public.pickup_identity_status), (select count(*) from public.listings))"
FULL_BEFORE=$($P -At -c "$(fp "'-'" "'-'" "'-'")")
BEFORE=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR")"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
AFTER=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR")")
$P -c "insert into public.t_results(name, ok) values ('apart from the three new tables, eleven new functions, two new triggers and the two replaced payment steps, nothing in the database changed (functions, permissions, triggers, tables, columns, rules) -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
sqlcheck "applying changes no order, checkout, member approval, pickup setting or listing" "$ROWS" "$ROWS0"
sqlcheck "the replaced payment steps keep exactly the permissions they had (server only)" "select string_agg(proname||':'||coalesce(proacl::text,''), ' ' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('pickup_checkout_open','pickup_checkout_paid')" "$(echo "pickup_checkout_open:{postgres=X/postgres,service_role=X/postgres} pickup_checkout_paid:{postgres=X/postgres,service_role=X/postgres}")"
# Before any real record exists, the rehearsal rollback returns the database exactly to today's state; then the change applies again.
$P -v ON_ERROR_STOP=1 -f rollback.sql
ROLLED=$($P -At -c "$(fp "'-'" "'-'" "'-'")")
$P -c "insert into public.t_results(name, ok) values ('rehearsal rollback returns the database exactly to the state before the change -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
sqlcheck "after rollback the steps are again byte-for-byte the live ones" "$HASH" "$(cat live-hashes.txt)"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('the change applies cleanly again after a rollback', true)"
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
# Production switch-off: closes both, keeps every record, and paid pickups still finish.
$P -c "select set_config('test.uid', '00000000-0000-0000-0000-000000000001', false); select public.owner_set_pickup_release('id_checks', true, 'Rehearsal: open before the switch-off test')" >/dev/null
$P -c "select public.t('a member starts a real ID check just before the switch-off', 'service_role', NULL, \$\$SELECT public.pickup_identity_check_attach((public.pickup_identity_check_start(public.u(2), 'live')->>'check_id')::uuid, 'vs_live_2a')::text\$\$, 'true')" >/dev/null
$P -c "select public.t('a buyer reaches the payment page just before the switch-off', 'service_role', NULL, \$\$SELECT public.rehearsal_keep('r', 'live', public.u(701), public.u(21))\$\$, '5728')" >/dev/null
KEEP="select concat_ws('/', (select count(*) from public.orders), (select md5(string_agg(c::text, ',' order by c.order_id)) from public.pickup_checkouts c), (select md5(string_agg(i::text, ',' order by i.id)) from public.pickup_identity_checks i), (select count(*) from public.pickup_tax_ledger), (select count(*) from public.pickup_identity_status))"
KEEP0=$($P -At -c "$KEEP")
$P -v ON_ERROR_STOP=1 -f recovery.sql
sqlcheck "switch-off keeps every order, checkout, ID check, tax line and approval exactly as it was" "$KEEP" "$KEEP0"
sqlcheck "switch-off closes both switches and records it" "select live_payments_enabled::text||paid_id_checks_enabled::text||'/'||(select count(*) from public.pickup_payment_release_history where note = 'Closed by recovery.sql (production switch-off)') from public.pickup_payment_release" "falsefalse/2"
$P -c "select public.t('after switch-off the Owner control cannot reopen anything', 'authenticated', '00000000-0000-0000-0000-000000000001', \$\$SELECT public.owner_set_pickup_release('payments', true, 'trying to reopen after switch-off')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('after switch-off no new real pickup payment can start', 'service_role', NULL, \$\$SELECT public.rehearsal_quote('live', public.u(700), public.u(20))\$\$, 'ERROR: real pickup payments are not released')" >/dev/null
$P -c "select public.t('after switch-off no new paid ID check can start', 'service_role', NULL, \$\$SELECT public.pickup_identity_check_start(public.u(22), 'live')::text\$\$, 'ERROR: PICKUP_ID_CHECKS_CLOSED: ID checks are not open yet')" >/dev/null
$P -c "select public.t('after switch-off the payment already under way is still accepted', 'service_role', NULL, \$\$SELECT public.pickup_checkout_paid(public.o('r'), 'pi_live_r', 5728, 'usd', 'live')->>'already'\$\$, 'false')" >/dev/null
$P -c "select public.t('after switch-off the ID check already under way is still recorded', 'service_role', NULL, \$\$SELECT public.pickup_identity_check_finish('vs_live_2a', 'verified', NULL, NULL)->>'status'\$\$, 'verified')" >/dev/null
$P -c "select public.t('after switch-off the Owner still sees the real figures', 'authenticated', '00000000-0000-0000-0000-000000000001', \$\$SELECT concat_ws('/', r->>'live_payments_enabled', r->>'paid_id_checks_enabled', r->>'real_paid_pickups', r->>'real_id_checks_passed') FROM public.owner_pickup_payment_release() r\$\$, 'false/false/3/4')" >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -c "select public.t('undoing the switch-off gives the Owner the control back, still closed until the Owner opens it', 'authenticated', '00000000-0000-0000-0000-000000000001', \$\$SELECT (SELECT live_payments_enabled::text || paid_id_checks_enabled::text FROM public.pickup_payment_release) || '/' || public.owner_set_pickup_release('payments', false, 'Rehearsal: control works again')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('and the control itself answers again', 'authenticated', '00000000-0000-0000-0000-000000000001', \$\$SELECT public.owner_set_pickup_release('payments', false, 'Rehearsal: control works again')::text || '/' || (public.owner_pickup_payment_release()->>'live_payments_enabled')\$\$, 'false/false')" >/dev/null
ROLL=$($P -At -f rollback.sql 2>&1 | head -1 || true)
$P -c "insert into public.t_results(name, ok) values (\$n\$the destructive rollback refuses to run once real records exist -> $ROLL\$n\$, \$g\$$ROLL\$g\$ like '%Real pickup payments or ID checks exist. Use recovery.sql%')"
sqlcheck "after the refused rollback every record and both switches are still there" "select (select count(*) from public.pickup_checkouts where environment='live')::text||'/'||(select count(*) from public.pickup_identity_checks where environment='live')::text||'/'||(to_regclass('public.pickup_payment_release') is not null)::text" "3/7/true"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok)=0 then 'ALL '||count(*)||' CHECKS PASSED' else count(*) filter (where not ok)||' OF '||count(*)||' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
