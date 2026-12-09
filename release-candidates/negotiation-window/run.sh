#!/usr/bin/env bash
# Rehearses the negotiation-window candidate on a throwaway local Postgres server built from the
# structure-only snapshot of the live database, with the live offer steps applied first.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../master-platform" "$HERE/../platform-corrections" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; MP=../master-platform; PC=../platform-corrections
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
$P -v ON_ERROR_STOP=1 -f $MP/seed/01_people_and_vault.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f $MP/seed/07_offers_payment.sql >/dev/null
$P -v ON_ERROR_STOP=1 --single-transaction -f $PC/offers.sql
HASH="select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('seller_counter_listing_offer','buyer_counter_listing_offer')"
LIVE="$(sort live-hashes.txt | paste -sd, -)"
sqlcheck "before: the two steps being replaced are byte-for-byte the ones live today" "$HASH" "$LIVE"
SKIP1="'seller_counter_listing_offer','buyer_counter_listing_offer','expire_listing_negotiations','t'"; F1="${FINGER/__SKIP__/$SKIP1}"
BEFORE=$($P -At -c "$F1"); ROWS="select md5(string_agg(id::text||amount::text||status||coalesce(counter_amount::text,'')||expires_at::text, ',' order by id)) from public.offers"; ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck "existing tables, columns, permissions, policies and every other step are unchanged" "select (\$\$$BEFORE\$\$ = ($F1))::text" "true"
sqlcheck "existing offers are untouched by applying the change" "$ROWS" "$ROWS0"
sqlcheck "guests and members cannot run the expiry step" "select (has_function_privilege('anon', 'public.expire_listing_negotiations()', 'EXECUTE') or has_function_privilege('authenticated', 'public.expire_listing_negotiations()', 'EXECUTE'))::text" "false"
sqlcheck "guests still cannot counter" "select (has_function_privilege('anon', 'public.buyer_counter_listing_offer(uuid,numeric)', 'EXECUTE') or has_function_privilege('anon', 'public.seller_counter_listing_offer(uuid,numeric)', 'EXECUTE'))::text" "false"
psql -X -h "$D1" -U authenticator -d postgres -q -v ON_ERROR_STOP=1 -f scenarios-a.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f window-over.sql >/dev/null
psql -X -h "$D1" -U authenticator -d postgres -q -v ON_ERROR_STOP=1 -f scenarios-b.sql >/dev/null
KEEP="select count(*) from public.offer_history"; H0=$($P -At -c "$KEEP"); O0=$($P -At -c "select count(*) from public.offers")
$P -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
sqlcheck "undo: the two steps are byte-for-byte the live ones again and the added step is gone" "select ($HASH) || '|' || (select count(*) from pg_proc where proname = 'expire_listing_negotiations')" "$LIVE|0"
sqlcheck "undo removed no offer and no history record" "select (select count(*) from public.offer_history) || '|' || (select count(*) from public.offers)" "$H0|$O0"
report "Negotiation window: 30 minutes from the first counteroffer, three buyer counteroffers"
[ "$FAILED" = 0 ]
