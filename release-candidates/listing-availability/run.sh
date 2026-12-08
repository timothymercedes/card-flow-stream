#!/usr/bin/env bash
# Rehearses the listing availability candidate on a throwaway local Postgres built from the structure-only snapshot of
# the live database (no live rows). The shared
# database is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END \$f\$;"
LIVE_HASH=98e15872a42b9c7ce48683abbfdbad25   # md5(pg_get_functiondef) of public.search_marketplace read from the live database on Dec 8 2026
H="select md5(pg_get_functiondef(oid)) from pg_proc where proname = 'search_marketplace' and pronamespace = 'public'::regnamespace"
G="select coalesce(proacl::text,'') from pg_proc where proname = 'search_marketplace' and pronamespace = 'public'::regnamespace"
[ "$($P -At -c "$H")" = "$LIVE_HASH" ] && echo "SNAPSHOT PASS  the rehearsal starts from the search that runs on the live site" || { echo "SNAPSHOT FAIL  rehearsal copy differs from live"; exit 1; }
GRANTS_BEFORE=$($P -At -c "$G")
[ "$($P -At -c "select md5(pg_get_functiondef(oid)) from pg_proc where proname = 'listing_reject_if_closed' and pronamespace = 'public'::regnamespace")" = "a5aa04bf4af2b3c73a24072741b2dc20" ] && echo "SNAPSHOT PASS  the closed-listing refusal rule matches the live site" || { echo "SNAPSHOT FAIL  refusal rule differs from live"; exit 1; }
$P -v ON_ERROR_STOP=1 -f setup.sql
$P -v ON_ERROR_STOP=1 -f seed.sql
OPEN='Zqx Open Auction,Zqx Open Card,Zqx Partly Sold'
ALL='Zqx Held By Offer,Zqx Open Auction,Zqx Open Card,Zqx Partly Sold,Zqx Sold At Auction,Zqx Sold Out,Zqx Traded'
# 1. Before: proves the fault (closed and sold-out items are returned) so the fix is tested against the real cause.
$M -v phase='BEFORE (fault shown)' -v expect_titles="$ALL" -v expect_total=7 -v expect_held=1 -v expect_bad=3 -v expect_auction=1 -f scenarios.sql >/dev/null
# 2. After the correction.
$P -v ON_ERROR_STOP=1 -f schema.sql
$M -v phase='AFTER' -v expect_titles="$OPEN" -v expect_total=3 -v expect_held=0 -v expect_bad=0 -v expect_auction=0 -f scenarios.sql >/dev/null
[ "$($P -At -c "$G")" = "$GRANTS_BEFORE" ] && echo "GRANTS PASS  who may call the search is unchanged" || echo "GRANTS FAIL"
# The held item becomes searchable again by itself once the hold is released (as the existing release does).
$P -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica; UPDATE public.listings SET closed_at = NULL, closed_by = NULL, closed_winner_id = NULL WHERE id = 'a0000000-0000-0000-0000-000000000002'"
$M -c "select public.t('AFTER a released hold is searchable again', 'anon', null, 'select public.search_marketplace(''Zqx Held By Offer'')->>''total''', '1')" >/dev/null
$P -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica; UPDATE public.listings SET closed_at = now(), closed_by = 'offer', closed_winner_id = '22222222-2222-2222-2222-222222222222' WHERE id = 'a0000000-0000-0000-0000-000000000002'"
# 3. Undo proof: the rollback restores the live search byte for byte.
$P -v ON_ERROR_STOP=1 -f rollback.sql
[ "$($P -At -c "$H")" = "$LIVE_HASH" ] && echo "ROLLBACK PASS  search restored to the live version" || echo "ROLLBACK FAIL"
$P -v ON_ERROR_STOP=1 -f schema.sql
$M -v phase='REAPPLIED' -v expect_titles="$OPEN" -v expect_total=3 -v expect_held=0 -v expect_bad=0 -v expect_auction=0 -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
