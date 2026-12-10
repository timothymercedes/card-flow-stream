#!/usr/bin/env bash
# Disposable local rehearsal only; never contacts the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0178_order_vault_ownership.sql" "$W/drizzle/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
FIX178=../drizzle/0178_order_vault_ownership.sql; [ -f "$FIX178" ] || FIX178=../../drizzle/migrations/0178_order_vault_ownership.sql
FAILED=0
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
$P -v ON_ERROR_STOP=1 -f "$FIX178"
F="select md5(coalesce(string_agg(x, ',' order by x),'')) from (select 'f:'||proname||md5(prosrc) x from pg_proc where pronamespace='public'::regnamespace and proname not in ('_bazaar_vault_acquire','bazaar_vault_ownership_repair','bazaar_order_vault_ownership','t','c') union all select 't:'||tgrelid::regclass::text||tgname||tgenabled::text from pg_trigger where not tgisinternal and tgname <> 'zzzz_bazaar_order_vault_ownership' union all select 'r:'||relname||coalesce(relacl::text,'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname <> 't_results' union all select 'p:'||polname||polrelid::regclass::text||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy) q"
ROWS="select (select count(*)::text from public.bazaar_orders)||'/'||(select count(*)::text from public.vault_cards)||'/'||(select count(*)::text from public.vault_acquisitions)"
BEFORE=$($P -At -c "$F"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }
sqlcheck "no existing function, trigger, table permission or policy changed" "select (\$\$$BEFORE\$\$ = ($F))::text" "true"
sqlcheck "applying the step changes no existing order or Vault row" "$ROWS" "$ROWS0"
sqlcheck "the new step runs after every existing Bazaar order step" "select (max(tgname)='zzzz_bazaar_order_vault_ownership')::text from pg_trigger where tgrelid='public.bazaar_orders'::regclass and not tgisinternal and tgtype & 2 = 0" "true"
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery.sql
$P -c "UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008005'" >/dev/null
sqlcheck "switch-off preserves all records and creates no new item" "select (select count(*) from public.vault_acquisitions where order_id='00000000-0000-0000-0000-000000008005')::text||'/'||(select count(*) >= 7 from public.vault_acquisitions)::text||'/'||has_function_privilege('service_role','public.bazaar_vault_ownership_repair(uuid)','EXECUTE')::text" "0/true/false"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -c "UPDATE public.bazaar_orders SET status='awaiting_fulfillment_approval', paid_at=now() WHERE id='00000000-0000-0000-0000-000000008005'" >/dev/null
sqlcheck "undo restores future acquisition without duplicating earlier items" "select (select count(*) from public.vault_acquisitions where order_id='00000000-0000-0000-0000-000000008005')::text||'/'||has_function_privilege('service_role','public.bazaar_vault_ownership_repair(uuid)','EXECUTE')::text" "1/true"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok)=0 then 'ALL '||count(*)||' CHECKS PASSED' else count(*) filter (where not ok)||' OF '||count(*)||' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
