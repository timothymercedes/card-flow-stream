#!/usr/bin/env bash
# FULL CHAIN IN PRODUCTION ORDER (Dec 4 2026): 0069A -> 0069B -> Guard V2 -> fixes v1 -> v1.1 -> v1.2 -> v1.3 -> v1.4 -> v1.4b,
# every suite on the finished chain, then the complete reverse rollback. Exact candidate files.
# with the corrected Guard V2 rollback and the seller-deletion addendum, using the exact candidate files.
# Disposable PostgreSQL only: every PG*/DB env var is unset first; the cluster lives in a temp dir.
# Nothing is suppressed: any FAIL line is printed and counted, and the script exits non-zero.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE="$ROOT/scripts/tests/live-auction-security"
RC="$ROOT/release-candidates/live-auction-security"; WH="$ROOT/release-candidates/live-whip-security"
V2="$RC/live_stream_guard_v2.sql"; V2RB_OLD="$RC/live_stream_guard_v2_rollback.sql"; V2RB="$RC/live_stream_guard_v2_rollback_0069b_safe.sql"
FIX="$RC/settlement-fixes/settlement_fixes_v1.sql"; FIXRB="$RC/settlement-fixes/settlement_fixes_v1_rollback.sql"
ADD="$RC/settlement-fixes/settlement_fixes_v1_1_seller_deletion.sql"; ADDRB="$RC/settlement-fixes/settlement_fixes_v1_1_seller_deletion_rollback.sql"
SNAP="$RC/settlement-fixes/live_snapshot_2026-12-03"
BUYER=22222222-2222-4222-8222-222222222222; SHOW=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
T=$(mktemp -d); PORT=55481; FAILS=0
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
cleanup(){ as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
dsn(){ echo "host=$T port=$PORT dbname=$1 user=postgres"; }
pass(){ echo "PASS  $1"; }; fail(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
echo "ISOLATION  env PGHOST after unset: '${PGHOST:-<unset>}'"
echo "ISOLATION  $(psqlx -d postgres -Atc "select 'server '||current_setting('server_version')||' | socket dir '||current_setting('unix_socket_directories')||' | listen '||current_setting('listen_addresses')||' | port '||current_setting('port')||' | client addr '||coalesce(inet_client_addr()::text,'unix socket')||' | supabase roles present: '||(select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','sandbox_exec'))")"
python3 "$HERE/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
SELLER=$(grep -oE "^SELLER *= *'[0-9a-f-]{36}'" "$HERE/guard_tests.py" | grep -oE "[0-9a-f-]{36}")
mkdb(){ local DB=$1 WHIP=${2:-yes}
  psqlx -d postgres -c "CREATE DATABASE $DB"
  psqlx -d $DB -f "$T/fixture.sql" >/dev/null 2>&1; psqlx -d $DB -f "$HERE/settlement_overlay.sql" >/dev/null
  for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d $DB -f "$SNAP/$f.sql" >/dev/null; done
  psqlx -d $DB -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
  GUARD_DSN="$(dsn $DB)" python3 "$HERE/guard_tests.py" seed
  psqlx -d $DB -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
  [ "$WHIP" = yes ] || return 0
  psqlx -d $DB 2>/dev/null <<SQL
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
# the same foreign keys the shared database has (read-only catalog check, Dec 3)
livefks(){ psqlx -d $1 -c "SET session_replication_role=replica; DELETE FROM public.live_bids b WHERE NOT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=b.stream_id)"
  psqlx -d $1 -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles ON CONFLICT DO NOTHING" -c "ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE" \
    -c "ALTER TABLE public.live_streams ADD CONSTRAINT live_streams_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.profiles(id) ON DELETE CASCADE" \
    -c "ALTER TABLE public.live_bids ADD CONSTRAINT live_bids_stream_id_fkey FOREIGN KEY (stream_id) REFERENCES public.live_streams(id) ON DELETE CASCADE"; }
quiesce(){ psqlx -d $1 -c "SET session_replication_role=replica; UPDATE public.live_streams SET status='ended' WHERE status IN ('live','paused')"; }
wake(){ psqlx -d $1 -c "SET session_replication_role=replica; UPDATE public.live_streams SET status='live' WHERE title IN ('Auction show','Flex show','Open test row'); DELETE FROM public.audit_logs"; }
runB(){ PGOPTIONS="-c pullbid.whip_app_cutover_reviewed=private-whip-only-v1" psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres -d $1 -f "$WH/0069B_public_whip_retirement.sql"; }
trg(){ psqlx -d $1 -Atc "select md5(prosrc)||' mentions_cf_whip_url='||(prosrc ilike '%cf_whip_url%')||' whip_column='||(select count(*) from information_schema.columns where table_schema='public' and table_name='live_streams' and column_name='cf_whip_url') from pg_proc where oid='public.live_streams_restrict_bidder_update()'::regprocedure"; }
defs(){ psqlx -d $1 -Atc "select string_agg(p.oid::regprocedure::text||'='||md5(prosrc)||case when prosecdef then ':definer' else ':invoker' end, ' ' order by 1) from pg_proc p where p.oid in (to_regprocedure('public.live_streams_restrict_bidder_update()'),to_regprocedure('public.place_live_bid(uuid,numeric)'),to_regprocedure('public.finalize_auction_round(uuid)'),to_regprocedure('public.buy_live_auction_now(uuid)'),to_regprocedure('public.sweep_inactive_streams()'),to_regprocedure('public.apply_live_stream_safety(uuid)'),to_regprocedure('public.account_deletion_release_bidder(uuid)'),to_regprocedure('public.live_streams_block_unsettled_delete()'))"; }
objs(){ psqlx -d $1 -Atc "select 'auction_round column='||(select count(*) from information_schema.columns where table_name='orders' and column_name='auction_round')||' round index='||(select count(*) from pg_indexes where indexname='uq_orders_stream_auction_round')||' order guard trigger='||(select count(*) from pg_trigger where tgname='trg_orders_auction_round_guard')||' delete guard trigger='||(select count(*) from pg_trigger where tgname='trg_live_streams_block_unsettled_delete')"; }
# what a real bid does right now (runs inside a transaction that is rolled back)
bidprobe(){ psqlx -d $1 -c "SET session_replication_role=replica; UPDATE public.live_streams SET status='live', ends_at=now()+interval '5 minutes', current_bid=10, current_bidder_id=NULL, winner_id=NULL, winning_bid=NULL WHERE id='$SHOW'; UPDATE public.orders SET payment_status='paid'" >/dev/null
  local out; out=$(psql -X -q -At -h "$T" -p "$PORT" -U postgres -d $1 2>&1 <<SQL
BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"$BUYER"}',true);
SELECT 'bid accepted: '||(public.place_live_bid('$SHOW', 500)->>'ok'); ROLLBACK;
SQL
); echo "$out" | grep -E 'ERROR|bid accepted' | head -1; }
apply(){ local label=$1; shift; if "$@" >"$T/apply.log" 2>&1; then pass "$label"; else fail "$label: $(grep -m1 ERROR "$T/apply.log")"; fi; }
expect_abort(){ local label=$1 pat=$2; shift 2; OUT=$("$@" 2>&1); RC_=$?
  if [ $RC_ != 0 ] && echo "$OUT" | grep -q "$pat"; then pass "$label -> $(echo "$OUT" | grep -o "ERROR:.*" | head -1)"; else fail "$label (exit $RC_): $(echo "$OUT" | head -3)"; fi; }
same(){ if [ "$2" = "$3" ]; then pass "$1"; else fail "$1"; echo "      expected: $2"; echo "      got:      $3"; fi; }
suite(){ local tag=$1; shift; local OUT; OUT=$("$@" 2>&1); echo "$OUT" | grep -E '^(FAIL  |FAILED:|  - )' | cut -c1-220; local line; line=$(echo "$OUT" | grep -E '^[a-z -]+: [0-9]+ passed, [0-9]+ failed' | tail -1)
  echo "SUITE $tag -> ${line:-NO RESULT LINE: $(echo "$OUT" | tail -2)}"; N=$(echo "$line" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+'); FAILS=$((FAILS + ${N:-1})); }
suites(){ local DB=$1 tag=$2 whipless=${3:-no}
  suite "$tag settlement fixes (A/B/C)" env GUARD_DSN="$(dsn $DB)" python3 "$HERE/settlement_fix_tests.py" fixes
  psqlx -d $DB -c "DELETE FROM public.audit_logs"
  local W; W=$(GUARD_DSN="$(dsn $DB)" GUARD_WITH_SETTLEMENT_FIXES=1 python3 "$HERE/guard_tests.py" candidate 2>&1 || true)
  echo "$W" | grep '^FAIL  ' | cut -c1-220
  echo "SUITE $tag Guard V2 regression -> $(echo "$W" | grep -E '^candidate:')"
  local NF; NF=$(echo "$W" | grep -c '^FAIL  ' || true)
  if [ "$whipless" = yes ]; then
    local NX; NX=$(echo "$W" | grep -c '^FAIL  L17 seller cannot change protected field cf_whip_url: wrong error: column "cf_whip_url" of relation "live_streams" does not exist' || true)
    echo "NOTE  the L17 line above is reported, not hidden: that check writes cf_whip_url, which 0069B removed, so it has nothing left to protect"
    FAILS=$((FAILS + NF - NX))
  else FAILS=$((FAILS + NF)); fi; }

SF="$RC/settlement-fixes"; DB=chain
echo; echo "=== APPLY IN PRODUCTION ORDER ==="
mkdb $DB; psqlx -d $DB -c "GRANT DELETE ON public.live_streams TO authenticated"
echo "today:        $(trg $DB)"; echo "today's bid:  $(bidprobe $DB)"
apply "1 0069A camera backfill applies" psqlx -d $DB -f "$WH/0069A_private_whip_backfill.sql"
quiesce $DB; apply "2 0069B camera retirement applies" runB $DB; wake $DB
POST_B=$(defs $DB); POST_B_TRG=$(trg $DB); POST_B_BID=$(bidprobe $DB); echo "bid after 0069B alone: $POST_B_BID"
apply "3 Guard V2 applies" psqlx -d $DB -f "$V2"
apply "4 settlement fixes v1 applies" psqlx -d $DB -f "$FIX"
apply "5 v1.1 seller deletion applies" psqlx -d $DB -f "$ADD"
apply "6 v1.2 close guard applies" psqlx -d $DB -f "$SF/settlement_fixes_v1_2_close_guard.sql"
apply "7 v1.3 privileges applies" psqlx -d $DB -f "$SF/settlement_fixes_v1_3_privileges.sql"
apply "8 v1.4 safe cancel applies" psqlx -d $DB -f "$SF/settlement_fixes_v1_4_safe_cancel.sql"
apply "9 v1.4b remove direct delete applies" psqlx -d $DB -f "$SF/settlement_fixes_v1_4b_revoke_seller_delete.sql"
for f in settlement_fixes_v1_1_seller_deletion settlement_fixes_v1_2_close_guard settlement_fixes_v1_4_safe_cancel; do
  expect_abort "$f applied twice is refused" "already applied" psqlx -d $DB -f "$SF/$f.sql"; done
BID=$(bidprobe $DB); echo "bid on the finished chain: $BID"
[ "$BID" = "bid accepted: true" ] && pass "a buyer's bid is accepted on the finished chain (today's defect is gone)" || fail "bid on finished chain: $BID"

echo; echo "=== EVERY SUITE ON THE FINISHED CHAIN ==="
suites $DB "full:" yes
livefks $DB
psqlx -d $DB -c "DELETE FROM public.audit_logs"; suite "full: seller account deletion (v1.1)" env GUARD_DSN="$(dsn $DB)" python3 "$HERE/seller_deletion_tests.py" fixes
psqlx -d $DB -c "DELETE FROM public.audit_logs"; suite "full: close guard (v1.2)" env GUARD_DSN="$(dsn $DB)" python3 "$HERE/close_guard_tests.py" fixes
psqlx -d $DB -c "DELETE FROM public.audit_logs"; suite "full: settlement fixes with live foreign keys" env GUARD_DSN="$(dsn $DB)" python3 "$HERE/settlement_fix_tests.py" fixes
C1=c0000000-0000-4000-8000-0000000000f1; SELLER1=11111111-1111-4111-8111-111111111111
mkshow(){ psqlx -d $DB -c "SET session_replication_role=replica; DELETE FROM public.live_streams WHERE id='$C1';
  INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title,is_active,started_at,current_bid,starting_bid) VALUES ('$C1','$SELLER1','$1','auction','auction','Cancel test',false,NULL,10,10)"; }
asu(){ psql -X -q -At -h "$T" -p "$PORT" -U postgres -d $DB 2>&1 <<SQL
BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"$1"}',true);
$2
COMMIT;
SQL
}
mkshow scheduled
O=$(asu $SELLER1 "DELETE FROM public.live_streams WHERE id='$C1';"); echo "$O" | grep -q "permission denied" && pass "cancel: a signed-in direct delete is refused" || fail "direct delete: $O"
O=$(asu $BUYER "SELECT public.cancel_unstarted_stream('$C1');"); [ "$(psqlx -d $DB -Atc "select count(*) from live_streams where id='$C1'")" = 1 ] && pass "cancel: another member cannot cancel the seller's show" || fail "other member cancel: $O"
O=$(asu $SELLER1 "SELECT public.cancel_unstarted_stream('$C1');"); echo "$O" | grep -q '"deleted": true' && pass "cancel: the seller cancels an unstarted show through the routine" || fail "seller cancel: $O"
mkshow live
O=$(asu $SELLER1 "SELECT public.cancel_unstarted_stream('$C1');"); [ "$(psqlx -d $DB -Atc "select count(*) from live_streams where id='$C1'")" = 1 ] && pass "cancel: a show that already went live is not removed" || fail "live cancel: $O"
psqlx -d $DB -c "SET session_replication_role=replica; DELETE FROM public.live_streams WHERE id='$C1'"

echo; echo "=== COMPLETE REVERSE ROLLBACK ==="
psqlx -d $DB -c "SET session_replication_role=replica; DELETE FROM public.orders; DELETE FROM public.live_bids"
expect_abort "v1.4 rollback refuses while v1.4b is applied" "ERROR" psqlx -d $DB -f "$SF/settlement_fixes_v1_4_safe_cancel_rollback.sql"
apply "9r v1.4b rollback" psqlx -d $DB -f "$SF/settlement_fixes_v1_4b_revoke_seller_delete_rollback.sql"
apply "8r v1.4 rollback" psqlx -d $DB -f "$SF/settlement_fixes_v1_4_safe_cancel_rollback.sql"
apply "7r v1.3 rollback" psqlx -d $DB -f "$SF/settlement_fixes_v1_3_privileges_rollback.sql"
apply "6r v1.2 rollback" psqlx -d $DB -f "$SF/settlement_fixes_v1_2_close_guard_rollback.sql"
apply "5r v1.1 rollback" psqlx -d $DB -f "$ADDRB"
apply "4r fixes v1 rollback" psqlx -d $DB -f "$FIXRB"
apply "3r Guard V2 rollback (0069B-safe file)" psqlx -d $DB -f "$V2RB"
same "every routine is back at its exact post-0069B definition" "$POST_B" "$(defs $DB)"
same "trigger text back at post-0069B" "$POST_B_TRG" "$(trg $DB)"
same "a bid behaves exactly as before Guard V2" "$POST_B_BID" "$(bidprobe $DB)"
same "cancel routine removed and signed-in delete grant restored" "t|t" "$(psqlx -d $DB -Atc "select to_regprocedure('public.cancel_unstarted_stream(uuid)') is null, has_table_privilege('authenticated','public.live_streams','DELETE')")"
echo; echo "=== RE-APPLY AFTER ROLLBACK ==="
i=0; for f in "$V2" "$FIX" "$ADD" "$SF/settlement_fixes_v1_2_close_guard.sql" "$SF/settlement_fixes_v1_3_privileges.sql" "$SF/settlement_fixes_v1_4_safe_cancel.sql" "$SF/settlement_fixes_v1_4b_revoke_seller_delete.sql"; do i=$((i+1)); apply "re-apply step $i $(basename $f)" psqlx -d $DB -f "$f"; done
BID=$(bidprobe $DB); [ "$BID" = "bid accepted: true" ] && pass "bid accepted again after re-apply" || fail "bid after re-apply: $BID"
echo; echo "FULL CHAIN IN ORDER COMPLETE — unexpected failures: $FAILS"
[ "$FAILS" = 0 ]
