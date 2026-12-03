#!/usr/bin/env bash
# Isolated verification of settlement_fixes_v1_2_close_guard.sql on top of Guard V2 + fixes v1 + v1.1.
# Disposable PostgreSQL only: every PG*/DB env var is unset first; the cluster lives in a temp dir.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL SUPABASE_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE="$ROOT/scripts/tests/live-auction-security"; RC="$ROOT/release-candidates/live-auction-security"; SF="$RC/settlement-fixes"
SNAP="$SF/live_snapshot_2026-12-03"
T=$(mktemp -d); PORT=55473; FAILS=0
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
cleanup(){ as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
dsn(){ echo "host=$T port=$PORT dbname=$1 user=postgres"; }
echo "ISOLATION  env PGHOST after unset: '${PGHOST:-<unset>}'"
echo "ISOLATION  $(psqlx -d postgres -Atc "select 'server '||current_setting('server_version')||' | socket dir '||current_setting('unix_socket_directories')||' | listen '||current_setting('listen_addresses')||' | port '||current_setting('port')||' | client '||coalesce(inet_client_addr()::text,'unix socket')||' | databases: '||(select string_agg(datname,',') from pg_database)")"
python3 "$HERE/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
psqlx -d postgres -c "CREATE DATABASE cg"
psqlx -d cg -f "$T/fixture.sql" >/dev/null 2>&1; psqlx -d cg -f "$HERE/settlement_overlay.sql" >/dev/null
for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d cg -f "$SNAP/$f.sql" >/dev/null; done
psqlx -d cg -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
GUARD_DSN="$(dsn cg)" python3 "$HERE/guard_tests.py" seed
psqlx -d cg -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
# the same foreign keys the shared database has (read-only catalog check, Dec 3)
psqlx -d cg -c "SET session_replication_role=replica; DELETE FROM public.live_bids b WHERE NOT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=b.stream_id)"
psqlx -d cg -c "ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE" \
  -c "ALTER TABLE public.live_streams ADD CONSTRAINT live_streams_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.profiles(id) ON DELETE CASCADE" \
  -c "ALTER TABLE public.live_bids ADD CONSTRAINT live_bids_stream_id_fkey FOREIGN KEY (stream_id) REFERENCES public.live_streams(id) ON DELETE CASCADE"
step(){ local label=$1; shift; if "$@" >"$T/step.log" 2>&1; then echo "PASS  $label"; else echo "FAIL  $label: $(grep -m1 ERROR "$T/step.log")"; FAILS=$((FAILS+1)); fi; }
suite(){ local tag=$1; shift; local OUT; OUT=$("$@" 2>&1); if [ "${VERBOSE:-0}" = 1 ]; then echo "$OUT" | cut -c1-230; else echo "$OUT" | grep -E '^(FAIL  |FAILED:|  - )' | cut -c1-230; fi
  local line; line=$(echo "$OUT" | grep -E '^[a-z0-9 -]+: [0-9]+ passed, [0-9]+ failed' | tail -1)
  echo "SUITE $tag -> ${line:-NO RESULT LINE: $(echo "$OUT" | tail -2)}"; N=$(echo "$line" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+'); FAILS=$((FAILS + ${N:-1})); }
objs(){ psqlx -d cg -Atc "select 'triggers on live_streams: '||string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid='public.live_streams'::regclass and not tgisinternal"; }
clean(){ psqlx -d cg -c "DELETE FROM public.audit_logs"; }

step "Guard V2 applies" psqlx -d cg -f "$RC/live_stream_guard_v2.sql"
step "settlement_fixes_v1 applies" psqlx -d cg -f "$SF/settlement_fixes_v1.sql"
step "v1.1 seller-deletion addendum applies" psqlx -d cg -f "$SF/settlement_fixes_v1_1_seller_deletion.sql"
objs
echo; echo "== Reproduce the gap WITHOUT v1.2 =="
VERBOSE=1 suite "reproduce (v1.2 not applied)" env GUARD_DSN="$(dsn cg)" python3 "$HERE/close_guard_tests.py" reproduce
echo; echo "== Apply settlement_fixes_v1_2_close_guard.sql (exact file) =="
step "v1.2 close guard applies" psqlx -d cg -f "$SF/settlement_fixes_v1_2_close_guard.sql"
if psqlx -d cg -f "$SF/settlement_fixes_v1_2_close_guard.sql" >"$T/again.log" 2>&1; then echo "FAIL  second apply should be refused"; FAILS=$((FAILS+1)); else echo "PASS  second apply refused -> $(grep -m1 -o 'ERROR:.*' "$T/again.log")"; fi
objs
VERBOSE=1 suite "close guard (v1.2 applied)" env GUARD_DSN="$(dsn cg)" python3 "$HERE/close_guard_tests.py" fixes
echo; echo "== Regression with v1.2 applied =="
clean; suite "settlement fixes A/B/C" env GUARD_DSN="$(dsn cg)" python3 "$HERE/settlement_fix_tests.py" fixes
clean; suite "seller account deletion (v1.1)" env GUARD_DSN="$(dsn cg)" python3 "$HERE/seller_deletion_tests.py" fixes
clean; suite "Guard V2 full suite" env GUARD_DSN="$(dsn cg)" GUARD_WITH_SETTLEMENT_FIXES=1 python3 "$HERE/guard_tests.py" candidate
clean; suite "close guard again (repeatable)" env GUARD_DSN="$(dsn cg)" python3 "$HERE/close_guard_tests.py" fixes
echo; echo "== Rollback of v1.2 only =="
step "v1.2 rollback runs" psqlx -d cg -f "$SF/settlement_fixes_v1_2_close_guard_rollback.sql"
step "v1.2 rollback runs twice" psqlx -d cg -f "$SF/settlement_fixes_v1_2_close_guard_rollback.sql"
objs
clean; suite "after rollback the gap is back (rollback complete)" env GUARD_DSN="$(dsn cg)" python3 "$HERE/close_guard_tests.py" reproduce
clean; suite "after rollback: settlement fixes A/B/C unchanged" env GUARD_DSN="$(dsn cg)" python3 "$HERE/settlement_fix_tests.py" fixes
step "v1.2 re-applies after rollback" psqlx -d cg -f "$SF/settlement_fixes_v1_2_close_guard.sql"
clean; suite "close guard after re-apply" env GUARD_DSN="$(dsn cg)" python3 "$HERE/close_guard_tests.py" fixes
echo; echo "TOTAL FAILURES: $FAILS"; exit $((FAILS>0))
