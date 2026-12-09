#!/usr/bin/env bash
# Rehearses the vault-ownership candidate on a throwaway local Postgres server built from the
# structure-only snapshot of the live database: one with the live offer steps (master-platform), one with the
# live Community activity steps. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../master-platform" "$HERE/../community-activity" "$HERE/../member-account-sync" "$W"/
  mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0157_community_activity_deleted_posts.sql" "$W/drizzle/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; MP=../master-platform; CA=../community-activity; AS=../member-account-sync
FIX157=../drizzle/0157_community_activity_deleted_posts.sql; [ -f "$FIX157" ] || FIX157=../../drizzle/migrations/0157_community_activity_deleted_posts.sql
FAILED=0
T_FN="CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END \$f\$;"
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(pol.polname || coalesce(pg_get_expr(pol.polqual, pol.polrelid),'') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid),''), ',' order by pol.polrelid::text, pol.polname) from pg_policy pol),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in (__SKIP__)),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname <> 't_results'"
base() { # $1 = work dir
  initdb -D "$1/data" -U postgres -A trust >/dev/null
  pg_ctl -D "$1/data" -o "-k $1 -c listen_addresses=''" -l "$1/log" -w start >/dev/null
  P="psql -X -h $1 -U postgres -d postgres -q"
  $P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
  gunzip -c $S/snapshot-tables.sql.gz > "$1/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$1/functions.sql"
  for pass in 1 2; do
    $P -f "$1/tables.sql" >/dev/null 2>"$1/tables.err" || true
    PGOPTIONS='-c check_function_bodies=off' $P -f "$1/functions.sql" >/dev/null 2>"$1/functions.err" || true
  done
  $P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
  $P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
}
report() { # $1 = title
  echo "== $1"
  $P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
  $P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
  [ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ] || FAILED=1
}
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }

D1=$(mktemp -d); trap 'pg_ctl -D "$D1/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D1"' EXIT
base "$D1"
$P -v ON_ERROR_STOP=1 -c "$T_FN"
$P -v ON_ERROR_STOP=1 -f $MP/setup.sql
for f in $MP/schema/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f"; done
for f in $MP/seed/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
# Offers the seeds leave accepted and unpaid, so the Vault offer payment path has something real to settle.
$P -At -c "select 'accepted unpaid Vault offers in the rehearsal data: ' || count(*) from public.vault_offers where status='accepted' and paid_at is null"
F="select md5(coalesce(string_agg(x, ',' order by x),'')) from (select 'f:'||proname||md5(prosrc) x from pg_proc where pronamespace='public'::regnamespace and proname not in ('order_vault_ownership','vault_incoming_guard','listing_incoming_vault_guard','t','c','acq') union all select 't:'||tgrelid::regclass::text||tgname||tgenabled::text from pg_trigger where not tgisinternal and tgname not in ('zzzz_order_vault_ownership','a_vault_incoming_guard','a_listing_incoming_vault_guard') union all select 'r:'||relname||coalesce(relacl::text,'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname not in ('vault_acquisitions','t_results') union all select 'p:'||polname||polrelid::regclass::text||coalesce(pg_get_expr(polqual,polrelid),'') from pg_policy where polrelid::regclass::text not like '%vault_acquisitions') q"
ROWS="select md5((select count(*)||coalesce(md5(string_agg(id::text||payment_status||status, ',' order by id)),'') from public.orders) || (select count(*)||coalesce(md5(string_agg(id::text||user_id::text||visibility||is_sold::text, ',' order by id)),'') from public.vault_cards) || (select count(*)::text from public.listings))"
BEFORE=$($P -At -c "$F"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck "every existing step, trigger, permission and policy is unchanged by applying the change" "select (\$\$$BEFORE\$\$ = ($F))::text" "true"
sqlcheck "existing orders, Vault items and listings are untouched by applying the change" "$ROWS" "$ROWS0"
sqlcheck "the ownership step runs after every existing order step" "select (max(tgname) = 'zzzz_order_vault_ownership')::text from pg_trigger where tgrelid='public.orders'::regclass and not tgisinternal and tgtype & 2 = 0" "true"
sqlcheck "browsers cannot run the ownership step themselves" "select (has_function_privilege('anon', 'public.order_vault_ownership()', 'EXECUTE') or has_function_privilege('authenticated', 'public.order_vault_ownership()', 'EXECUTE'))::text" "false"
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery.sql
$P -c "UPDATE public.orders SET payment_status = 'paid' WHERE id = '00000000-0000-0000-0000-000000007006'" >/dev/null
sqlcheck "switched off: a new payment creates no item, and every earlier item and record is still there" "select (select count(*) from public.vault_acquisitions where order_id='00000000-0000-0000-0000-000000007006')::text || '/' || (select (count(*) >= 8)::text from public.vault_acquisitions)" "0/true"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
report "Vault ownership after a paid purchase"
[ "$FAILED" = 0 ]
