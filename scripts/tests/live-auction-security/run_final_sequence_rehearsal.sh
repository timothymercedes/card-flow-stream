#!/usr/bin/env bash
# FINAL sequence rehearsal (Dec 3 2026): the full migration sequence and the full rollback sequence,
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
T=$(mktemp -d); PORT=55469; FAILS=0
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

echo; echo "=== SEQUENCE 1 (recommended): 0069A -> 0069B -> Guard V2 -> settlement fixes v1 -> v1.1 addendum ==="
mkdb seq1; TODAY=$(defs seq1); echo "today:        $(trg seq1)"; echo "today's bid:  $(bidprobe seq1)"
apply "0069A applies" psqlx -d seq1 -f "$WH/0069A_private_whip_backfill.sql"
expect_abort "0069B refused without the operator attestation" "cutover attestation" psqlx -d seq1 -f "$WH/0069B_public_whip_retirement.sql"
quiesce seq1; apply "0069B applies" runB seq1; wake seq1
POST_B=$(defs seq1); POST_B_TRG=$(trg seq1); POST_B_BID=$(bidprobe seq1); echo "after 0069B: $POST_B_TRG"; echo "bid after 0069B (before Guard V2): $POST_B_BID"
apply "Guard V2 applies" psqlx -d seq1 -f "$V2"
apply "settlement_fixes_v1 applies" psqlx -d seq1 -f "$FIX"
apply "settlement_fixes_v1_1_seller_deletion applies" psqlx -d seq1 -f "$ADD"
expect_abort "addendum applied twice is refused" "already applied" psqlx -d seq1 -f "$ADD"
echo "after all:   $(trg seq1) | $(objs seq1)"; echo "bid after all: $(bidprobe seq1)"
suites seq1 "seq1:" yes
livefks seq1
suite "seq1: seller account deletion (addendum)" env GUARD_DSN="$(dsn seq1)" python3 "$HERE/seller_deletion_tests.py" fixes
suite "seq1: settlement fixes re-run with the delete guard + live foreign keys" env GUARD_DSN="$(dsn seq1)" python3 "$HERE/settlement_fix_tests.py" fixes

echo; echo "--- ROLLBACK SEQUENCE 1: addendum rollback -> fixes rollback -> Guard V2 rollback (0069B-safe) ---"
psqlx -d seq1 -c "SET session_replication_role=replica; DELETE FROM public.orders; DELETE FROM public.live_bids"
apply "addendum rollback" psqlx -d seq1 -f "$ADDRB"
suite "seq1: after the addendum rollback the seller-deletion gap is back (proves the rollback is complete)" env GUARD_DSN="$(dsn seq1)" python3 "$HERE/seller_deletion_tests.py" reproduce
apply "fixes rollback" psqlx -d seq1 -f "$FIXRB"
apply "Guard V2 rollback (0069B-safe file)" psqlx -d seq1 -f "$V2RB"
echo "after rollback: $(trg seq1) | $(objs seq1)"
same "rollback returns every routine to the exact post-0069B (pre-Guard-V2) definition" "$POST_B" "$(defs seq1)"
same "trigger no longer mentions cf_whip_url and the column stays removed" "$POST_B_TRG" "$(trg seq1)"
same "a bid behaves exactly as it did before Guard V2" "$POST_B_BID" "$(bidprobe seq1)"
apply "rollback is repeatable (second run changes nothing)" psqlx -d seq1 -f "$V2RB"
same "definitions unchanged by the repeat" "$POST_B" "$(defs seq1)"
apply "re-apply after rollback: Guard V2" psqlx -d seq1 -f "$V2"
apply "re-apply after rollback: settlement_fixes_v1" psqlx -d seq1 -f "$FIX"
apply "re-apply after rollback: addendum" psqlx -d seq1 -f "$ADD"
psqlx -d seq1 -c "SET session_replication_role=replica; ALTER TABLE public.live_bids DROP CONSTRAINT live_bids_stream_id_fkey; ALTER TABLE public.live_streams DROP CONSTRAINT live_streams_seller_id_fkey; ALTER TABLE public.profiles DROP CONSTRAINT profiles_id_fkey"
# the inactivity sweep records its "needs staff review" note at most once per show per hour (by design),
# so notes left by the earlier runs in this same database are cleared before the suite is repeated
psqlx -d seq1 -c "DELETE FROM public.audit_logs"
suite "seq1: settlement fixes after rollback + re-apply" env GUARD_DSN="$(dsn seq1)" python3 "$HERE/settlement_fix_tests.py" fixes

echo; echo "--- HAZARD PROOF: the EARLIER Guard V2 rollback file after 0069B ---"
mkdb haz; psqlx -d haz -f "$WH/0069A_private_whip_backfill.sql" >/dev/null 2>&1; quiesce haz; runB haz; wake haz; HB=$(trg haz)
psqlx -d haz -f "$V2" >/dev/null; psqlx -d haz -f "$V2RB_OLD" >/dev/null 2>&1; echo "earlier rollback file leaves: $(trg haz)   (0069B had left: $HB)"
[ "$(trg haz)" != "$HB" ] && pass "confirmed: the earlier file does NOT return to the post-0069B trigger (it names the removed column)" || fail "hazard not reproduced"
echo "bid after the earlier rollback file: $(bidprobe haz)"
apply "the 0069B-safe file repairs that state" psqlx -d haz -f "$V2RB"; same "repaired to the post-0069B trigger" "$HB" "$(trg haz)"

echo; echo "=== SEQUENCE 2: Guard V2 -> fixes -> addendum with NO camera-security change (cf_whip_url still present) ==="
mkdb seq2 no; TODAY2=$(defs seq2); echo "today: $(trg seq2)"
apply "Guard V2 applies" psqlx -d seq2 -f "$V2"; apply "settlement_fixes_v1 applies" psqlx -d seq2 -f "$FIX"; apply "addendum applies" psqlx -d seq2 -f "$ADD"
suites seq2 "seq2:"
livefks seq2
suite "seq2: seller account deletion (addendum)" env GUARD_DSN="$(dsn seq2)" python3 "$HERE/seller_deletion_tests.py" fixes
psqlx -d seq2 -c "SET session_replication_role=replica; DELETE FROM public.orders; DELETE FROM public.live_bids"
apply "addendum rollback" psqlx -d seq2 -f "$ADDRB"; apply "fixes rollback" psqlx -d seq2 -f "$FIXRB"; apply "Guard V2 rollback (0069B-safe file)" psqlx -d seq2 -f "$V2RB"
same "with the column present the new rollback restores today's definitions byte for byte" "$TODAY2" "$(defs seq2)"
echo "after rollback: $(trg seq2) | $(objs seq2)"

echo; echo "=== SEQUENCE 3 (unsafe order, must stop cleanly): Guard V2 + fixes + addendum, then 0069A -> 0069B ==="
mkdb seq3; psqlx -d seq3 -f "$V2"; psqlx -d seq3 -f "$FIX"; psqlx -d seq3 -f "$ADD"
apply "0069A applies after Guard V2 + fixes + addendum" psqlx -d seq3 -f "$WH/0069A_private_whip_backfill.sql"
quiesce seq3; B4="$(defs seq3) $(trg seq3)"
expect_abort "0069B aborts at its pinned-trigger check" "trigger differs from reviewed repository definition" runB seq3
same "the aborted 0069B changed nothing" "$B4" "$(defs seq3) $(trg seq3)"

echo; echo "=== SELLER-DELETION DEFECT REPRODUCTION on Guard V2 + settlement_fixes_v1 (no addendum) ==="
mkdb repro no; psqlx -d repro -f "$V2"; psqlx -d repro -f "$FIX"; livefks repro
suite "repro: defect exists without the addendum" env GUARD_DSN="$(dsn repro)" python3 "$HERE/seller_deletion_tests.py" reproduce

echo; echo "FINAL SEQUENCE REHEARSAL COMPLETE — unexpected failures: $FAILS"
[ "$FAILS" = 0 ]
