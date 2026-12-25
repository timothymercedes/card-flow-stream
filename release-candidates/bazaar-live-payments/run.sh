#!/usr/bin/env bash
# Disposable local rehearsal only; never contacts the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0256_tax_state_register.sql" "$W/drizzle/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
for d in /nix/store/*-postgresql-1[5-9]*/bin; do [ -x "$d/initdb" ] && { export PATH="$d:$PATH"; break; }; done
cd "$HERE"; S=../security-order-addresses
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
# Bring the three steps this change relies on or replaces up to what is live today, then prove they are the live ones.
$P -v ON_ERROR_STOP=1 -f "$TAX" >/dev/null
$P -v ON_ERROR_STOP=1 -f base-live-functions.sql
$P -v ON_ERROR_STOP=1 -f setup.sql
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }
HASH="select string_agg(proname||' '||md5(prosrc), E'\n' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('bazaar_reserve_order_inventory','bazaar_settle_order','owner_tax_nexus_progress')"
sqlcheck "before: the stock hold, the settlement step and the Tax Center step are byte-for-byte the ones live today" "$HASH" "$(cat live-hashes.txt)"
# fp <functions left out> <triggers left out> <tables left out> <constraints left out>
fp() { echo "select md5(coalesce(string_agg(x, ',' order by x),'')) from (
  select 'f:'||proname||md5(prosrc)||coalesce(proacl::text,'')||prosecdef::text x from pg_proc where pronamespace='public'::regnamespace and proname not in ('t','c',$1)
  union all select 't:'||tgrelid::regclass::text||tgname||tgenabled::text from pg_trigger where not tgisinternal and tgname not in ($2)
  union all select 'r:'||relname||coalesce(relacl::text,'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname not in ('t_results',$3)
  union all select 'k:'||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and conname not in ($4) and coalesce((select relname::text from pg_class where oid=conrelid),'') not in ('t_results',$3)
  union all select 'p:'||polname||polrelid::regclass::text||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy) q"; }
NEWF="'bazaar_payment_release_history_locked','bazaar_live_payments_enabled','owner_bazaar_payment_release','owner_set_bazaar_live_payments','bazaar_orders_environment_guard','owner_tax_nexus_progress'"
NEWT="'bazaar_payment_release_history_locked','bazaar_orders_environment_guard'"
NEWR="'bazaar_payment_release','bazaar_payment_release_history'"
NEWK="'bazaar_orders_environment_check'"
ROWS="select (select count(*)::text from public.bazaar_orders)||'/'||(select md5(string_agg(o::text, ',' order by o.id)) from public.bazaar_orders o)||'/'||(select count(*)::text from public.orders)||'/'||(select md5(string_agg(r::text, ',' order by r.code)) from public.tax_state_register r)"
FULL_BEFORE=$($P -At -c "$(fp "'-'" "'-'" "'-'" "'-'")")
BEFORE=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR" "$NEWK")"); ROWS0=$($P -At -c "$ROWS")
NEXUS_BEFORE=$($P -At -c "select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-00000000000a\"}', false); select md5(string_agg(p::text, ',' order by p.code)) from public.owner_tax_nexus_progress() p" | tail -1)
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
AFTER=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWR" "$NEWK")")
$P -c "insert into public.t_results(name, ok) values ('apart from the two new tables, five new functions, one new trigger, the widened check and the replaced Tax Center step, nothing in the database changed -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
sqlcheck "applying changes no existing PB Bazaar order, Marketplace order or tax register row" "$ROWS" "$ROWS0"
NEXUS_AFTER=$($P -At -c "select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-00000000000a\"}', false); select md5(string_agg(p::text, ',' order by p.code)) from public.owner_tax_nexus_progress() p" | tail -1)
$P -c "insert into public.t_results(name, ok) values ('with no real PB Bazaar sale, the Tax Center shows exactly the same figures for all 56 places as before -> $NEXUS_BEFORE / $NEXUS_AFTER', '$NEXUS_BEFORE' = '$NEXUS_AFTER' and length('$NEXUS_BEFORE') = 32)"
# Before any real order exists, the rehearsal rollback returns the database exactly to today's state; then the change applies again.
$P -v ON_ERROR_STOP=1 -f rollback.sql
ROLLED=$($P -At -c "$(fp "'-'" "'-'" "'-'" "'-'")")
$P -c "insert into public.t_results(name, ok) values ('rehearsal rollback returns the database exactly to the state before the change -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
sqlcheck "after rollback the three steps are again byte-for-byte the live ones" "$HASH" "$(cat live-hashes.txt)"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('the change applies cleanly again after a rollback', true)"
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
# Production switch-off: closes real payments, keeps every record.
$P -c "select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-00000000000a\"}', false); select public.owner_set_bazaar_live_payments(true, 'Rehearsal: open before the switch-off test')" >/dev/null
KEEP="select (select count(*)::text from public.bazaar_orders)||'/'||(select md5(string_agg(o::text, ',' order by o.id)) from public.bazaar_orders o)||'/'||(select count(*)::text from public.bazaar_order_items)"
KEEP0=$($P -At -c "$KEEP")
$P -v ON_ERROR_STOP=1 -f recovery.sql
sqlcheck "switch-off keeps every PB Bazaar order and order line exactly as it was" "$KEEP" "$KEEP0"
sqlcheck "switch-off closes real payments and records it" "select (select live_enabled::text from public.bazaar_payment_release)||'/'||(select note from public.bazaar_payment_release_history order by id desc limit 1)" "false/Closed by recovery.sql (production switch-off)"
$P -c "select public.t('after switch-off the Owner control cannot reopen real payments', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT public.owner_set_bazaar_live_payments(true, 'trying to reopen after switch-off')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select public.t('after switch-off no new real order can be created', 'service_role', NULL, \$\$INSERT INTO public.bazaar_orders(buyer_id,store_id,source,environment,currency,subtotal_cents,total_cents,tax_calculation_status,tax_provider,tax_jurisdiction) VALUES ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000100','buy_now','live','usd',100,100,'quoted_verified','stripe_tax','US-NY-10001') RETURNING environment\$\$, 'ERROR: BAZAAR_LIVE_NOT_RELEASED%')" >/dev/null
$P -c "select public.t('after switch-off the Owner still sees the real sales figures', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT (r->>'live_enabled') || '/' || (r->>'real_paid_orders') FROM public.owner_bazaar_payment_release() r\$\$, 'false/3')" >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -c "select public.t('undoing the switch-off gives the Owner the control back, still closed until the Owner opens it', 'authenticated', '00000000-0000-0000-0000-00000000000a', \$\$SELECT (SELECT live_enabled::text FROM public.owner_bazaar_payment_release() r, LATERAL (SELECT (r->>'live_enabled') AS live_enabled) z) || '/' || public.owner_set_bazaar_live_payments(false, 'Rehearsal: control works again')::text\$\$, 'false/false')" >/dev/null
ROLL=$($P -At -f rollback.sql 2>&1 | head -1 || true)
$P -c "insert into public.t_results(name, ok) values (\$n\$the destructive rollback refuses to run once real orders exist -> $ROLL\$n\$, \$g\$$ROLL\$g\$ like '%Real PB Bazaar orders exist. Use recovery.sql%')"
sqlcheck "after the refused rollback every record and the switch are still there" "select (select count(*) from public.bazaar_orders where environment='live')::text||'/'||(to_regclass('public.bazaar_payment_release') is not null)::text" "4/true"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok)=0 then 'ALL '||count(*)||' CHECKS PASSED' else count(*) filter (where not ok)||' OF '||count(*)||' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
