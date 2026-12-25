#!/usr/bin/env bash
# Rehearses the Owner-approved offer/payment windows on throwaway local PostgreSQL only.
# The shared database is never contacted. No live rows or settings are changed.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../master-platform" "$HERE/../platform-corrections" "$HERE/../negotiation-window" "$HERE/../unpaid-win-recovery" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; MP=../master-platform; PC=../platform-corrections; NW=../negotiation-window; UW=../unpaid-win-recovery
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"

base() {
  local d="$1"
  initdb -D "$d/data" -U postgres -A trust >/dev/null
  pg_ctl -D "$d/data" -o "-k $d -c listen_addresses=''" -l "$d/log" -w start >/dev/null
  local q="psql -X -h $d -U postgres -d postgres -q"
  $q -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
  gunzip -c $S/snapshot-tables.sql.gz > "$d/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$d/functions.sql"
  for pass in 1 2; do
    $q -f "$d/tables.sql" >/dev/null 2>"$d/tables.err" || true
    PGOPTIONS='-c check_function_bodies=off' $q -f "$d/functions.sql" >/dev/null 2>"$d/functions.err" || true
  done
  $q -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
  $q -v ON_ERROR_STOP=1 -f $S/harness-post.sql
}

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


check_live_hash() {
  local signature="$1" expected="$2" got
  got=$($P -At -c "select md5(pg_get_functiondef('${signature}'::regprocedure))")
  $P -v ON_ERROR_STOP=1 -c "INSERT INTO public.t_results(name, ok) VALUES ('live definition verified: ${signature}', '${got}' = '${expected}')"
}

D1=$(mktemp -d); D2=$(mktemp -d)
cleanup() { pg_ctl -D "$D1/data" stop -m immediate >/dev/null 2>&1 || true; pg_ctl -D "$D2/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D1" "$D2"; }
trap cleanup EXIT

# Marketplace and Vault offers.
base "$D1"
P="psql -X -h $D1 -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -c "$T_FN"
$P -v ON_ERROR_STOP=1 -f $MP/setup.sql
for f in $MP/schema/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f"; done
$P -v ON_ERROR_STOP=1 -f $MP/seed/01_people_and_vault.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f $MP/seed/07_offers_payment.sql >/dev/null
$P -v ON_ERROR_STOP=1 --single-transaction -f $PC/offers.sql
$P -v ON_ERROR_STOP=1 --single-transaction -f $NW/schema.sql
while IFS='=' read -r signature hash; do
  case "$signature" in \#*|"") continue;; public.expire_unpaid_live_win*) continue;; esac
  check_live_hash "$signature" "$hash"
done < live-hashes.txt
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -v ON_ERROR_STOP=1 -f scenarios-offers.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f rollback.sql
$P -v ON_ERROR_STOP=1 -c "INSERT INTO public.t_results(name, ok) VALUES ('rollback removes only the new overloads and preserves the old entry points', to_regprocedure('public.seller_counter_listing_offer(uuid,numeric,integer)') IS NULL AND to_regprocedure('public.buyer_counter_listing_offer(uuid,numeric,integer)') IS NULL AND to_regprocedure('public.respond_vault_offer(uuid,text,bigint,integer)') IS NULL AND to_regprocedure('public.seller_counter_listing_offer(uuid,numeric)') IS NOT NULL)"

echo '== Marketplace and Vault offer windows'
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]

# Live-auction wins use the existing live-win fixture and only the live portion of this package.
base "$D2"
P="psql -X -h $D2 -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $UW/setup.sql
$P -v ON_ERROR_STOP=1 -f $UW/schema.sql
check_live_hash "public.expire_unpaid_live_win(uuid,boolean)" "308e6039e139752937b1646290caad90"
$P -v ON_ERROR_STOP=1 -f live.sql
$P -v ON_ERROR_STOP=1 -f live.sql
$P -v ON_ERROR_STOP=1 -f scenarios-live.sql >/dev/null
echo '== Unpaid live-auction win window'
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else ' [got ' || coalesce(got,'null') || ']' end from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
