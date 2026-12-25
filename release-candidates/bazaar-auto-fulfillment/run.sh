#!/usr/bin/env bash
# Disposable local rehearsal only; never contacts the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../bazaar-live-payments" "$HERE/../payment-release-row-fix" "$W"/
  mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0256_tax_state_register.sql" "$W/drizzle/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
for d in /nix/store/*-postgresql-1[5-9]*/bin; do [ -x "$d/initdb" ] && { export PATH="$d:$PATH"; break; }; done
cd "$HERE"; S=../security-order-addresses; B=../bazaar-live-payments
TAX=../drizzle/0256_tax_state_register.sql; [ -f "$TAX" ] || TAX=../../drizzle/migrations/0256_tax_state_register.sql
T_FN="CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 150), got LIKE _expect);
END \$f\$;"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -c "$T_FN"
# Bring PB Bazaar up to what is live today: the real-payments package (0285) and its single-row repair (0286).
$P -v ON_ERROR_STOP=1 -f "$TAX" >/dev/null
$P -v ON_ERROR_STOP=1 -f $B/base-live-functions.sql
$P -v ON_ERROR_STOP=1 -f $B/setup.sql
$P -v ON_ERROR_STOP=1 --single-transaction -f $B/schema.sql
$P -v ON_ERROR_STOP=1 -c "$(awk '/CREATE OR REPLACE FUNCTION public.owner_set_bazaar_live_payments/,/^END \$\$;/' ../payment-release-row-fix/schema.sql)"
$P -v ON_ERROR_STOP=1 -f setup.sql
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }
HASH="select string_agg(proname||' '||md5(prosrc), E'\n' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('bazaar_settle_order','notify_user')"
sqlcheck "before: the settlement step and the notice step this change relies on are byte-for-byte the ones live today" "$HASH" "$(cat live-hashes.txt)"
fp() { echo "select md5(coalesce(string_agg(x, ',' order by x),'')) from (
  select 'f:'||proname||md5(prosrc)||coalesce(proacl::text,'')||prosecdef::text x from pg_proc where pronamespace='public'::regnamespace and proname not in ('t','c',$1)
  union all select 't:'||tgrelid::regclass::text||tgname||tgenabled::text from pg_trigger where not tgisinternal and tgname not in ($2)
  union all select 'r:'||relname||coalesce(relacl::text,'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname not in ('t_results',$3)
  union all select 'k:'||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and coalesce((select relname::text from pg_class where oid=conrelid),'') not in ('t_results',$3)
  union all select 'i:'||indexrelid::regclass::text from pg_index where indrelid::regclass::text not in (select 'bazaar_'||x from unnest(array[$4]) x) and indrelid in (select oid from pg_class where relnamespace='public'::regnamespace)
  union all select 'p:'||polname||polrelid::regclass::text||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy) q"; }
NEWF="'bazaar_fulfillment_history_locked','bazaar_fulfillment_note_exception','bazaar_supplier_capability','bazaar_auto_order_open','bazaar_fulfillment_running','bazaar_record_supplier_capability','bazaar_auto_claim','bazaar_auto_begin_place','bazaar_auto_placed','bazaar_auto_reserve_payment','bazaar_auto_payment_confirmed','bazaar_auto_payment_refused','bazaar_auto_shipped','bazaar_auto_delivered','bazaar_auto_attempt_failed','bazaar_auto_wait','bazaar_auto_exception','owner_bazaar_fulfillment','owner_set_bazaar_fulfillment','owner_pause_bazaar_fulfillment','owner_set_bazaar_supplier_automation','owner_resolve_bazaar_exception'"
NEWT="'bazaar_fulfillment_control_history_locked','bazaar_supplier_capability_checks_locked'"
NEWR="'bazaar_fulfillment_control','bazaar_fulfillment_control_history','bazaar_supplier_automation','bazaar_supplier_capability_checks','bazaar_supplier_orders','bazaar_supplier_payments','bazaar_fulfillment_exceptions'"
NEWI="'fulfillment_control','fulfillment_control_history','supplier_automation','supplier_capability_checks','supplier_orders','supplier_payments','fulfillment_exceptions'"
ROWS="select (select count(*)::text from public.bazaar_orders)||'/'||coalesce((select md5(string_agg(o::text, ',' order by o.id)) from public.bazaar_orders o),'-')||'/'||(select count(*)::text from public.bazaar_order_item_fulfillments)||'/'||(select count(*)::text from public.orders)||'/'||(select count(*)::text from public.bazaar_suppliers)"
FULL_BEFORE=$($P -At -c "$(fp "'-'" "'-'" "'-'" "'-'")")
BEFORE=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR" "$NEWI")"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
AFTER=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR" "$NEWI")")
$P -c "insert into public.t_results(name, ok) values ('apart from the seven new tables, their twenty-two functions and two triggers, nothing in the database changed (no live function is replaced) -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
sqlcheck "applying changes no existing PB Bazaar order, fulfillment line, Marketplace order or supplier" "$ROWS" "$ROWS0"
sqlcheck "after applying, the settlement and notice steps are still byte-for-byte the live ones" "$HASH" "$(cat live-hashes.txt)"
sqlcheck "every new function fixes its search path" "select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ($NEWF) and not coalesce(proconfig::text,'') like '%search_path=%'" "0"
sqlcheck "no visitor or member can run any server or internal step" "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ($NEWF) and p.proname not like 'owner\\_%' and p.prorettype <> 'trigger'::regtype and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))" "0"
sqlcheck "no visitor can run an Owner step" "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ($NEWF) and p.proname like 'owner\\_%' and has_function_privilege('anon', p.oid, 'execute')" "0"
# Before any record exists, the rehearsal rollback returns the database exactly to today's state; then it applies again.
$P -v ON_ERROR_STOP=1 -f rollback.sql
ROLLED=$($P -At -c "$(fp "'-'" "'-'" "'-'" "'-'")")
$P -c "insert into public.t_results(name, ok) values ('rehearsal rollback returns the database exactly to the state before the change -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('the change applies cleanly again after a rollback', true)"
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
# Two spending decisions at the same moment: only what fits under the limit is reserved.
$P -v ON_ERROR_STOP=1 -c "select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-00000000000a\"}', false); select public.bazaar_record_supplier_capability('00000000-0000-0000-0000-000000000201', true, true, 50000, 'Race rehearsal: verified again'); select public.owner_set_bazaar_supplier_automation('00000000-0000-0000-0000-000000000201', true, true, 'Race rehearsal: both on again'); select public.owner_set_bazaar_fulfillment(true, 3000, 3000, 500, 100, 'Race rehearsal: only one order fits'); update public.bazaar_supplier_payments set reserved_at = now() - interval '25 hours' where supplier_order_id is not null; select public.rehearsal_order('21','live',ARRAY['00000000-0000-0000-0000-000000000201']::uuid[],2000,800,4000); select public.rehearsal_order('22','live',ARRAY['00000000-0000-0000-0000-000000000201']::uuid[],2000,800,4000); select public.bazaar_auto_claim(public.ord('21')), public.bazaar_auto_placed(public.so('21'),'CJ1021','SD1021'), public.bazaar_auto_claim(public.ord('22')), public.bazaar_auto_placed(public.so('22'),'CJ1022','SD1022')" >/dev/null
for n in 21 22; do $P -At -c "select public.bazaar_auto_reserve_payment(public.so('$n'), 2000, 'RACE$n')" > "$D/race$n" & done; wait
RACE=$(cat "$D/race21" "$D/race22" | sort | tr '\n' ' ')
$P -c "insert into public.t_results(name, ok) values (\$n\$two \$20 payments asked for at the same moment under a \$30 limit: one is reserved, one waits -> $RACE\$n\$, \$g\$$RACE\$g\$ = 'over_daily_limit reserved ')"
for n in 1 2; do $P -At -c "select public.bazaar_auto_claim(public.rehearsal_order('3$n','live',ARRAY['00000000-0000-0000-0000-000000000201']::uuid[],500,800,2000))" >/dev/null; done
$P -At -c "select public.rehearsal_order('40','live',ARRAY['00000000-0000-0000-0000-000000000201']::uuid[],500,800,2000)" >/dev/null
for n in 1 2 3; do $P -At -c "select public.bazaar_auto_claim(public.ord('40'))" > "$D/claim$n" & done; wait
CLAIM=$(cat "$D/claim1" "$D/claim2" "$D/claim3" | sort | tr '\n' ' ')
$P -c "insert into public.t_results(name, ok) values (\$n\$three attempts to take the same order at the same moment create one supplier order -> $CLAIM\$n\$, \$g\$$CLAIM\$g\$ = 'already_claimed already_claimed claimed ')"
# Cancelled and refunded orders: never sent to a supplier, never paid for.
$P -v ON_ERROR_STOP=1 -f scenarios-refunds.sql >/dev/null
# Production switch-off: stops everything, keeps every record.
KEEP="select (select count(*)::text from public.bazaar_supplier_orders)||'/'||(select md5(string_agg(o::text, ',' order by o.id)) from public.bazaar_supplier_orders o)||'/'||(select count(*)::text||coalesce(sum(amount_cents),0)::text from public.bazaar_supplier_payments)||'/'||(select count(*)::text from public.bazaar_fulfillment_exceptions)||'/'||(select count(*)::text from public.bazaar_supplier_capability_checks)"
KEEP0=$($P -At -c "$KEEP"); HIST0=$($P -At -c "select count(*) from public.bazaar_fulfillment_control_history")
$P -v ON_ERROR_STOP=1 -f recovery.sql
sqlcheck "switch-off keeps every supplier order, payment, exception and check exactly as it was" "$KEEP" "$KEEP0"
sqlcheck "switch-off stops automatic buying, pauses it, switches every supplier off and records it" "select (select auto_enabled::text||paused::text from public.bazaar_fulfillment_control)||'/'||(select count(*) from public.bazaar_supplier_automation where auto_order or auto_pay)||'/'||(select count(*)-$HIST0 from public.bazaar_fulfillment_control_history)||'/'||(select note from public.bazaar_fulfillment_control_history order by id desc limit 1)" "falsetrue/0/1/Switched off by recovery.sql (production switch-off)"
$P -c "select public.t('after switch-off the server cannot take an order', 'service_role', NULL, \$\$SELECT public.bazaar_auto_claim(public.ord('11'))\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('after switch-off the server cannot ask for a supplier payment', 'service_role', NULL, \$\$SELECT public.bazaar_auto_reserve_payment(public.so('22'), 2000, 'X')\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('after switch-off the Owner control cannot switch it back on', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT public.owner_set_bazaar_fulfillment(true, NULL, NULL, NULL, NULL, 'trying to switch on after switch-off')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('after switch-off a supplier that already shipped can still be recorded, so customers get their tracking', 'service_role', NULL, \$\$SELECT public.bazaar_auto_delivered(public.so('07'))\$\$, 'delivered')" >/dev/null
$P -c "select public.t('after switch-off the Owner still sees the dashboard', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT (r->'control'->>'auto_enabled') || '/' || (r->'money'->>'supplier_paid_cents') FROM public.owner_bazaar_fulfillment() r\$\$, 'false/3950')" >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -c "select public.t('undoing the switch-off gives the controls back, with everything still off', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT public.owner_set_bazaar_fulfillment(false, NULL, NULL, NULL, NULL, 'Rehearsal: control works again')::text || '/' || (SELECT (r->'control'->>'paused') FROM public.owner_bazaar_fulfillment() r)\$\$, 'false/true')" >/dev/null
KEEP1=$($P -At -c "$KEEP")
ROLL=$($P -At -f rollback.sql 2>&1 | head -1 || true)
$P -c "insert into public.t_results(name, ok) values (\$n\$the destructive rollback refuses to run once records exist -> $ROLL\$n\$, \$g\$$ROLL\$g\$ like '%Fulfillment records exist. Use recovery.sql%')"
sqlcheck "after the refused rollback every record is still there" "$KEEP" "$KEEP1"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok)=0 then 'ALL '||count(*)||' CHECKS PASSED' else count(*) filter (where not ok)||' OF '||count(*)||' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
