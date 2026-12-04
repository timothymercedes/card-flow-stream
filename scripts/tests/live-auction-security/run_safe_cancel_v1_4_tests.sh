#!/usr/bin/env bash
# v1.4 safe cancellation (cancel_unstarted_stream) + v1.4b on the FULL candidate chain
# (Guard V2 -> fixes v1 -> v1.1 -> v1.2 -> v1.3 -> v1.4 -> v1.4b), exact candidate files.
# Disposable PostgreSQL only: every PG*/DB env var is unset first; the cluster lives in a temp dir.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL SUPABASE_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE="$ROOT/scripts/tests/live-auction-security"; RC="$ROOT/release-candidates/live-auction-security"; SF="$RC/settlement-fixes"
SNAP="$SF/live_snapshot_2026-12-03"
T=$(mktemp -d); PORT=55477; FAILS=0; PASSES=0
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
cleanup(){ as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
dsn(){ echo "host=$T port=$PORT dbname=$1 user=postgres"; }
echo "ISOLATION  env PGHOST after unset: '${PGHOST:-<unset>}'"
echo "ISOLATION  $(psqlx -d postgres -Atc "select 'server '||current_setting('server_version')||' | socket dir '||current_setting('unix_socket_directories')||' | listen '||current_setting('listen_addresses')||' | port '||current_setting('port')||' | client '||coalesce(inet_client_addr()::text,'unix socket')")"
python3 "$HERE/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
psqlx -d postgres -c "CREATE DATABASE sc"
psqlx -d sc -f "$T/fixture.sql" >/dev/null 2>&1; psqlx -d sc -f "$HERE/settlement_overlay.sql" >/dev/null
for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d sc -f "$SNAP/$f.sql" >/dev/null; done
psqlx -d sc -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
GUARD_DSN="$(dsn sc)" python3 "$HERE/guard_tests.py" seed
psqlx -d sc -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
psqlx -d sc -c "SET session_replication_role=replica; DELETE FROM public.live_bids b WHERE NOT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=b.stream_id)"
psqlx -d sc -c "ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE" \
  -c "ALTER TABLE public.live_streams ADD CONSTRAINT live_streams_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.profiles(id) ON DELETE CASCADE" \
  -c "ALTER TABLE public.live_bids ADD CONSTRAINT live_bids_stream_id_fkey FOREIGN KEY (stream_id) REFERENCES public.live_streams(id) ON DELETE CASCADE"
# Same as the shared database (read-only check Dec 4 2026): the signed-in role holds table DELETE on shows
# but there is NO delete row rule; credentials cascade with the show.
psqlx -d sc -c "GRANT DELETE ON public.live_streams TO authenticated" \
  -c "DROP TABLE IF EXISTS public.live_stream_credentials" \
  -c "CREATE TABLE public.live_stream_credentials(stream_id uuid PRIMARY KEY REFERENCES public.live_streams(id) ON DELETE CASCADE, cf_stream_key text)"
pass(){ echo "PASS  $1"; PASSES=$((PASSES+1)); }; fail(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
step(){ local label=$1; shift; if "$@" >"$T/step.log" 2>&1; then pass "$label"; else fail "$label: $(grep -m1 ERROR "$T/step.log")"; fi; }
SELLER=11111111-1111-4111-8111-111111111111; SELLER2=99999999-9999-4999-8999-999999999999
BUYER=22222222-2222-4222-8222-222222222222; ADMIN=77777777-7777-4777-8777-777777777777
mk(){ # mk <id> <status> [extra SET sql]  -> fixture show owned by SELLER (triggers bypassed, superuser)
  psqlx -d sc -c "SET session_replication_role=replica; DELETE FROM public.live_stream_credentials WHERE stream_id='$1'; DELETE FROM public.live_streams WHERE id='$1';
    INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title,is_active,started_at,current_bid,starting_bid)
    VALUES ('$1','$SELLER','$2','auction','auction','Cancel test',false,NULL,10,10);
    INSERT INTO public.live_stream_credentials(stream_id,cf_stream_key) VALUES ('$1','secret');
    ${3:-}"; }
as_user(){ # as_user <uid|-> <sql>  -> output or ERROR line
  local claims="{\"role\":\"authenticated\",\"sub\":\"$1\"}" role=authenticated
  if [ "$1" = "-" ]; then claims='{"role":"anon"}'; role=anon; fi
  psql -X -q -At -h "$T" -p "$PORT" -U postgres -d sc 2>&1 <<SQL
BEGIN; SET LOCAL ROLE $role; SELECT set_config('request.jwt.claims','$claims',true);
$2
COMMIT;
SQL
}
exists(){ psqlx -d sc -Atc "select count(*) from public.live_streams where id='$1'"; }
expect(){ local label=$1 pat=$2 out=$3; if echo "$out" | grep -qE "$pat"; then pass "$label"; else fail "$label -> got: $(echo "$out" | tail -2 | tr '\n' ' ' | cut -c1-200)"; fi; }
S1=c0000000-0000-4000-8000-000000000001

echo; echo "== Apply the chain (exact candidate files) =="
step "Guard V2 applies" psqlx -d sc -f "$RC/live_stream_guard_v2.sql"
step "settlement_fixes_v1 applies" psqlx -d sc -f "$SF/settlement_fixes_v1.sql"
step "v1.1 seller deletion applies" psqlx -d sc -f "$SF/settlement_fixes_v1_1_seller_deletion.sql"
step "v1.2 close guard applies" psqlx -d sc -f "$SF/settlement_fixes_v1_2_close_guard.sql"
step "v1.3 privileges applies" psqlx -d sc -f "$SF/settlement_fixes_v1_3_privileges.sql"

echo; echo "== BEFORE v1.4 (today's behaviour) =="
mk $S1 scheduled
OUT=$(as_user $SELLER "DELETE FROM public.live_streams WHERE id='$S1' AND seller_id='$SELLER';")
[ "$(exists $S1)" = 1 ] && pass "B1 today the seller's direct delete removes nothing (no delete row rule) and reports no error" || fail "B1 direct delete unexpectedly removed the show"
expect "B2 today the routine does not exist" "does not exist" "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"

echo; echo "== Apply v1.4 =="
step "v1.4 safe cancel applies" psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel.sql"
if psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel.sql" >"$T/again.log" 2>&1; then fail "second apply should be refused"; else pass "second apply refused -> $(grep -m1 -o 'ERROR:.*' "$T/again.log")"; fi
expect "1 routine runs with owner rights, fixed search path, not callable signed-out" "^t\|t\|f\|t$" "$(psqlx -d sc -Atc "select prosecdef, proconfig::text like '%search_path=public%', has_function_privilege('anon','public.cancel_unstarted_stream(uuid)','EXECUTE'), has_function_privilege('authenticated','public.cancel_unstarted_stream(uuid)','EXECUTE') from pg_proc where oid='public.cancel_unstarted_stream(uuid)'::regprocedure")"

checks(){
mk $S1 scheduled
expect "2 signed-out caller is refused" "permission denied" "$(as_user - "SELECT public.cancel_unstarted_stream('$S1');")"
expect "3 another seller gets 'not found' and nothing is removed" '"deleted": false' "$(as_user $SELLER2 "SELECT public.cancel_unstarted_stream('$S1');")"; [ "$(exists $S1)" = 1 ] || fail "3b show was removed by another seller"
expect "4 a buyer gets 'not found' and nothing is removed" '"reason": "not_found"' "$(as_user $BUYER "SELECT public.cancel_unstarted_stream('$S1');")"; [ "$(exists $S1)" = 1 ] || fail "4b show was removed by a buyer"
expect "5 staff are not the seller: 'not found', nothing removed" '"deleted": false' "$(as_user $ADMIN "SELECT public.cancel_unstarted_stream('$S1');")"; [ "$(exists $S1)" = 1 ] || fail "5b show was removed by staff"
expect "6 the seller cancels their own unstarted show" '"deleted": true' "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"
[ "$(exists $S1)" = 0 ] && pass "7 the show row is gone" || fail "7 the show row is still there"
[ "$(psqlx -d sc -Atc "select count(*) from public.live_stream_credentials where stream_id='$S1'")" = 0 ] && pass "8 its private stream credentials are gone with it" || fail "8 credentials left behind"
expect "9 cancelling again is harmless (already gone)" '"reason": "not_found"' "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"
expect "10 a missing id is refused" "A show is required" "$(as_user $SELLER "SELECT public.cancel_unstarted_stream(NULL);")"
local n=11
for case in "live|live|UPDATE public.live_streams SET is_active=true, started_at=now() WHERE id='$S1';" \
            "paused|paused|UPDATE public.live_streams SET started_at=now() WHERE id='$S1';" \
            "ended|ended|UPDATE public.live_streams SET started_at=now()-interval '1 hour', ended_at=now() WHERE id='$S1';" \
            "scheduled but marked active|scheduled|UPDATE public.live_streams SET is_active=true WHERE id='$S1';" \
            "scheduled but has a start time|scheduled|UPDATE public.live_streams SET started_at=now() WHERE id='$S1';" \
            "scheduled but has an end time|scheduled|UPDATE public.live_streams SET ended_at=now() WHERE id='$S1';" \
            "scheduled with a current bidder|scheduled|UPDATE public.live_streams SET current_bidder_id='$BUYER' WHERE id='$S1';" \
            "scheduled with a recorded winner|scheduled|UPDATE public.live_streams SET winner_id='$BUYER' WHERE id='$S1';"; do
    IFS='|' read -r label status extra <<<"$case"; mk $S1 "$status" "$extra"
    expect "$n a $label show is refused" "has not started" "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"
    [ "$(exists $S1)" = 1 ] || fail "$n-b the $label show was removed"; n=$((n+1))
done
for case in "a bid|INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number) VALUES ('$S1','$BUYER',20,0);" \
            "an order|INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,status,payment_status) VALUES ('$S1','$BUYER','$SELLER',20,'pending','unpaid');" \
            "a receipt|INSERT INTO public.receipts(stream_id,buyer_id,seller_id,amount) VALUES ('$S1','$BUYER','$SELLER',20);"; do
    IFS='|' read -r label extra <<<"$case"; mk $S1 scheduled "$extra"
    expect "$n a scheduled show with $label is refused" "already has bids or orders" "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"
    [ "$(exists $S1)" = 1 ] || fail "$n-b the show with $label was removed"; n=$((n+1))
    psqlx -d sc -c "SET session_replication_role=replica; DELETE FROM public.live_bids WHERE stream_id='$S1'; DELETE FROM public.orders WHERE stream_id='$S1'; DELETE FROM public.receipts WHERE stream_id='$S1'"
done
local before; before=$(psqlx -d sc -Atc "select count(*) from public.live_streams where id<>'$S1'")
mk $S1 scheduled; as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');" >/dev/null
[ "$(psqlx -d sc -Atc "select count(*) from public.live_streams where id<>'$S1'")" = "$before" ] && pass "$n no other show is touched" || fail "$n another show changed"
}
checks

echo; echo "== Cancel racing 'go live + first bid' (40 rounds, two connections) =="
RACE_BAD=0; CANCEL_WON=0; LIVE_WON=0
for i in $(seq 1 40); do
  mk $S1 scheduled
  # odd rounds give the cancel a head start, even rounds the go-live, so both orders are exercised
  ( [ $((i % 2)) = 0 ] && sleep 0.03; as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');" >"$T/r_cancel.log" 2>&1 ) &
  ( [ $((i % 2)) = 1 ] && sleep 0.03; psql -X -q -At -h "$T" -p "$PORT" -U postgres -d sc >"$T/r_live.log" 2>&1 <<SQL
SET session_replication_role=replica;
BEGIN;
UPDATE public.live_streams SET status='live', is_active=true, started_at=now(), ends_at=now()+interval '5 minutes' WHERE id='$S1';
INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number) SELECT '$S1','$BUYER',20,0 WHERE EXISTS (SELECT 1 FROM public.live_streams WHERE id='$S1');
COMMIT;
SQL
  ) &
  wait
  SHOWS=$(exists $S1); BIDS=$(psqlx -d sc -Atc "select count(*) from public.live_bids where stream_id='$S1'")
  if [ "$SHOWS" = 0 ] && [ "$BIDS" = 0 ]; then CANCEL_WON=$((CANCEL_WON+1))
  elif [ "$SHOWS" = 1 ] && [ "$BIDS" = 1 ] && grep -q "has not started" "$T/r_cancel.log"; then LIVE_WON=$((LIVE_WON+1))
  else RACE_BAD=$((RACE_BAD+1)); echo "   round $i inconsistent: show=$SHOWS bids=$BIDS cancel=$(tr '\n' ' ' <"$T/r_cancel.log" | cut -c1-120)"; fi
  psqlx -d sc -c "SET session_replication_role=replica; DELETE FROM public.live_bids WHERE stream_id='$S1'"
done
[ "$RACE_BAD" = 0 ] && pass "R1 40 races: cancel won $CANCEL_WON (show and no bid), go-live won $LIVE_WON (show kept, bid kept, cancel refused); never a removed show with a bid" || fail "R1 $RACE_BAD inconsistent rounds"

echo; echo "== Chain regression with v1.4 applied =="
suite(){ local tag=$1; shift; local OUT; OUT=$("$@" 2>&1); echo "$OUT" | grep -E '^(FAIL  |FAILED:|  - )' | cut -c1-230
  local line; line=$(echo "$OUT" | grep -E '^[a-z0-9 -]+: [0-9]+ passed, [0-9]+ failed' | tail -1)
  echo "SUITE $tag -> ${line:-NO RESULT LINE: $(echo "$OUT" | tail -2)}"; N=$(echo "$line" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+'); FAILS=$((FAILS + ${N:-1})); }
psqlx -d sc -c "SET session_replication_role=replica; DELETE FROM public.live_stream_credentials WHERE stream_id='$S1'; DELETE FROM public.live_streams WHERE id='$S1'; DELETE FROM public.audit_logs"
suite "close guard (v1.2)" env GUARD_DSN="$(dsn sc)" python3 "$HERE/close_guard_tests.py" fixes
psqlx -d sc -c "DELETE FROM public.audit_logs"
suite "settlement fixes A/B/C" env GUARD_DSN="$(dsn sc)" python3 "$HERE/settlement_fix_tests.py" fixes
psqlx -d sc -c "DELETE FROM public.audit_logs"
suite "seller account deletion (v1.1)" env GUARD_DSN="$(dsn sc)" python3 "$HERE/seller_deletion_tests.py" fixes

echo; echo "== Apply v1.4b (remove the signed-in role's table DELETE on shows) =="
step "v1.4b applies" psqlx -d sc -f "$SF/settlement_fixes_v1_4b_revoke_seller_delete.sql"
mk $S1 scheduled
expect "V1 a signed-in direct delete is now refused outright" "permission denied" "$(as_user $SELLER "DELETE FROM public.live_streams WHERE id='$S1';")"
expect "V2 the routine still cancels the seller's unstarted show" '"deleted": true' "$(as_user $SELLER "SELECT public.cancel_unstarted_stream('$S1');")"
expect "V3 the server credential keeps delete" "^t$" "$(psqlx -d sc -Atc "select has_table_privilege('service_role','public.live_streams','DELETE')")"

echo; echo "== Rollback order =="
if psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel_rollback.sql" >"$T/rb.log" 2>&1; then fail "v1.4 rollback must refuse while v1.4b is applied"; else pass "v1.4 rollback refuses while v1.4b is applied -> $(grep -m1 -o 'ERROR:.*' "$T/rb.log")"; fi
step "v1.4b rollback runs" psqlx -d sc -f "$SF/settlement_fixes_v1_4b_revoke_seller_delete_rollback.sql"
step "v1.4 rollback runs" psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel_rollback.sql"
step "v1.4 rollback runs twice" psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel_rollback.sql"
expect "RB1 after rollback: routine gone, signed-in table DELETE back" "^t\|t$" "$(psqlx -d sc -Atc "select to_regprocedure('public.cancel_unstarted_stream(uuid)') is null, has_table_privilege('authenticated','public.live_streams','DELETE')")"
step "v1.4 applies again after rollback" psqlx -d sc -f "$SF/settlement_fixes_v1_4_safe_cancel.sql"
echo; echo "safe-cancel v1.4: $PASSES passed, $FAILS failed"
[ "$FAILS" = 0 ]
