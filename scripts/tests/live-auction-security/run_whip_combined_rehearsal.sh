#!/usr/bin/env bash
# Combined migration rehearsal: camera-security 0069A/0069B together with Live Stream Guard V2 and
# settlement_fixes_v1, in both orders, using the exact candidate files. Disposable PostgreSQL only:
# every PG*/DB env var is unset first and the cluster listens on a private socket directory.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE="$ROOT/scripts/tests/live-auction-security"
RC="$ROOT/release-candidates/live-auction-security"; WH="$ROOT/release-candidates/live-whip-security"
V2="$RC/live_stream_guard_v2.sql"; V2RB="$RC/live_stream_guard_v2_rollback.sql"
FIX="$RC/settlement-fixes/settlement_fixes_v1.sql"; FIXRB="$RC/settlement-fixes/settlement_fixes_v1_rollback.sql"
SNAP="$RC/settlement-fixes/live_snapshot_2026-12-03"
T=$(mktemp -d); PORT=55467
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
cleanup(){ as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
dsn(){ echo "host=$T port=$PORT dbname=$1 user=postgres"; }
echo "ISOLATION  env PGHOST after unset: '${PGHOST:-<unset>}'"
echo "ISOLATION  $(psqlx -d postgres -Atc "select 'server '||current_setting('server_version')||' | socket dir '||current_setting('unix_socket_directories')||' | listen '||current_setting('listen_addresses')||' | port '||current_setting('port')||' | data '||current_setting('data_directory')||' | client addr '||coalesce(inet_client_addr()::text,'unix socket')||' | supabase roles present: '||(select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','sandbox_exec'))")"
python3 "$HERE/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
SELLER=$(grep -oE "^SELLER *= *'[0-9a-f-]{36}'" "$HERE/guard_tests.py" | grep -oE "[0-9a-f-]{36}")
mkdb(){ # today's schema + trigger, plus the tables 0069A/B inspect and 61 historical WHIP rows
  local DB=$1
  psqlx -d postgres -c "CREATE DATABASE $DB"
  psqlx -d $DB -f "$T/fixture.sql" >/dev/null 2>&1; psqlx -d $DB -f "$HERE/settlement_overlay.sql" >/dev/null
  for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d $DB -f "$SNAP/$f.sql" >/dev/null; done
  psqlx -d $DB -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
  GUARD_DSN="$(dsn $DB)" python3 "$HERE/guard_tests.py" seed
  psqlx -d $DB -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
  psqlx -d $DB <<SQL
DROP TABLE IF EXISTS public.live_stream_credentials;
CREATE TABLE public.live_stream_credentials(stream_id uuid PRIMARY KEY REFERENCES public.live_streams(id) ON DELETE CASCADE,
  cf_live_input_id text, cf_rtmps_url text, cf_stream_key text);
CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN RETURN NEW; END \$f\$;
CREATE TABLE IF NOT EXISTS public.obs_profiles(user_id uuid PRIMARY KEY, cf_whip_url text);
SET session_replication_role=replica;
INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title,cf_whip_url)
SELECT gen_random_uuid(),'$SELLER','ended','auction','auction','Historical '||g,'https://fixtures.invalid/secret-'||g||'/webRTC/publish' FROM generate_series(1,61) g;
INSERT INTO public.live_stream_credentials(stream_id) SELECT id FROM public.live_streams WHERE cf_whip_url IS NOT NULL AND title<'Historical 5';
SQL
}
quiesce(){ psqlx -d $1 -c "SET session_replication_role=replica; UPDATE public.live_streams SET status='ended' WHERE status IN ('live','paused')"; }
wake(){ psqlx -d $1 -c "SET session_replication_role=replica; UPDATE public.live_streams SET status='live' WHERE title IN ('Auction show','Flex show','Open test row'); DELETE FROM public.audit_logs"; }
runB(){ PGOPTIONS="-c pullbid.whip_app_cutover_reviewed=private-whip-only-v1" psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres -d $1 -f "$WH/0069B_public_whip_retirement.sql"; }
state(){ psqlx -d $1 -Atc "select 'public cf_whip_url column='||(select count(*) from information_schema.columns where table_schema='public' and table_name='live_streams' and column_name='cf_whip_url')||' private rows='||(select count(*) from public.live_stream_credentials c where to_jsonb(c)->>'cf_whip_url' is not null)||' trigger md5='||md5(prosrc)||' trigger mentions cf_whip_url='||(prosrc ilike '%cf_whip_url%') from pg_proc where oid='public.live_streams_restrict_bidder_update()'::regprocedure"; }
apply(){ local label=$1; shift; if "$@" >"$T/apply.log" 2>&1; then echo "PASS  $label"; else echo "FAIL  $label: $(grep -m1 ERROR "$T/apply.log")"; exit 1; fi; }
expect_abort(){ local label=$1 pat=$2; shift 2; set +e; OUT=$("$@" 2>&1); RC_=$?; set -e
  if [ $RC_ != 0 ] && echo "$OUT" | grep -q "$pat"; then echo "PASS  $label -> $(echo "$OUT" | grep -o "ERROR:.*" | head -1)"; else echo "FAIL  $label (exit $RC_): $OUT" | head -5; exit 1; fi; }
suites(){ local DB=$1 tag=$2
  GUARD_DSN="$(dsn $DB)" python3 "$HERE/settlement_fix_tests.py" fixes | grep -E '^fixes:' | sed "s/^/$tag settlement-fix suite -> /"
  psqlx -d $DB -c "DELETE FROM public.audit_logs"
  W=$(GUARD_DSN="$(dsn $DB)" GUARD_WITH_SETTLEMENT_FIXES=1 python3 "$HERE/guard_tests.py" candidate || true)
  echo "$W" | grep -E '^candidate:' | sed "s/^/$tag Guard V2 suite -> /"; echo "$W" | grep '^FAIL  ' | cut -c1-200 || true; }

echo; echo "== ORDER 1: camera security first (0069A -> 0069B), then Guard V2, then settlement fixes =="
mkdb order1; echo "before: $(state order1)"
apply "0069A applied on today's definitions" psqlx -d order1 -f "$WH/0069A_private_whip_backfill.sql"
expect_abort "0069B without the operator attestation is refused" "cutover attestation" psqlx -d order1 -f "$WH/0069B_public_whip_retirement.sql"
expect_abort "0069B while a genuine show is live is refused" "quiescent genuine host sessions" runB order1
quiesce order1
apply "0069B applied on today's trigger (pinned text matches)" runB order1
echo "after 0069B: $(state order1)"
apply "0069B repeat is a no-op" runB order1
wake order1
apply "Guard V2 (exact file) applies after 0069B" psqlx -d order1 -f "$V2"
apply "settlement_fixes_v1 (exact file) applies after 0069B + V2" psqlx -d order1 -f "$FIX"
echo "after V2 + fixes: $(state order1)"
suites order1 "order1:"
psqlx -d order1 -c "SET session_replication_role=replica; DELETE FROM public.orders"
psqlx -d order1 -f "$FIXRB" >/dev/null 2>&1 && echo "PASS  fixes rollback runs after 0069B"
psqlx -d order1 -f "$V2RB" >/dev/null 2>&1 && echo "INFO  Guard V2 rollback runs after 0069B" || echo "INFO  Guard V2 rollback FAILS after 0069B"
echo "after both rollbacks: $(state order1)"

echo; echo "== ORDER 2: Guard V2 first, then 0069A -> 0069B =="
mkdb order2; psqlx -d order2 -f "$V2"
apply "0069A applies after Guard V2" psqlx -d order2 -f "$WH/0069A_private_whip_backfill.sql"
quiesce order2; B4=$(state order2)
expect_abort "0069B after Guard V2 aborts at its pinned-trigger check" "trigger differs from reviewed repository definition" runB order2
[ "$B4" = "$(state order2)" ] && echo "PASS  aborted 0069B changed nothing ($B4)" || { echo "FAIL  state changed"; exit 1; }

echo; echo "== ORDER 3: Guard V2 + settlement fixes first, then 0069A -> 0069B =="
mkdb order3; psqlx -d order3 -f "$V2"; psqlx -d order3 -f "$FIX"
apply "0069A applies after Guard V2 + fixes" psqlx -d order3 -f "$WH/0069A_private_whip_backfill.sql"
quiesce order3; B4=$(state order3)
expect_abort "0069B after Guard V2 + fixes aborts at its pinned-trigger check" "trigger differs from reviewed repository definition" runB order3
[ "$B4" = "$(state order3)" ] && echo "PASS  aborted 0069B changed nothing ($B4)" || { echo "FAIL  state changed"; exit 1; }
wake order3; suites order3 "order3 (0069A only, public column still present):"
echo; echo "COMBINED REHEARSAL COMPLETE"
