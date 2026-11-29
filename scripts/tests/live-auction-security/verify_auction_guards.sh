#!/usr/bin/env bash
# Exact candidate SQL on disposable PostgreSQL + PostgREST. No shared database connection.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d); export PGHOST=$D PGPORT=55441 PGUSER=postgres PGDATABASE=postgres
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$D"; fi
pg_admin(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
pg_admin initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_admin pg_ctl -D "$D/data" -o "-k $D -p 55441 -c listen_addresses='127.0.0.1'" -l "$D/postgres.log" start -w >/dev/null
PGRST_PID=''
cleanup(){ if [ -n "$PGRST_PID" ]; then kill "$PGRST_PID" >/dev/null 2>&1 || true; fi; pg_admin pg_ctl -D "$D/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$D"; }
trap cleanup EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
expect_failure(){ local expected="$1"; shift; set +e; "$@" >"$D/expected.log" 2>&1; local status=$?; set -e; if [ "$status" = 0 ]; then echo "FAIL expected denial: $expected"; exit 1; fi; if ! grep -q "$expected" "$D/expected.log"; then echo "FAIL wrong denial for $expected"; cat "$D/expected.log"; exit 1; fi; }
reset_auction(){ q >/dev/null <<SQL
SET test.uid='11111111-1111-4111-8111-111111111111';
DELETE FROM public.orders WHERE stream_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DELETE FROM public.live_bids WHERE stream_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
UPDATE public.live_streams SET status='live',mode='auction',stream_type='auction',current_bid=10,current_bidder_id=NULL,
 winner_id=NULL,winner_username=NULL,winning_bid=NULL,round_number=0,ends_at=now()+interval '60 seconds',
 snipe_price=100,min_bid_increment=1,snipe_extends=0,sudden_death_enabled=false,sudden_death_active=false,
 sudden_death_max_triggers=3,sudden_death_seconds_added=5,quick_start_remaining=0,shipping_price=0
 WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
SQL
}
A=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
FLEX_MODE=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb
FLEX_TYPE=cccccccc-cccc-4ccc-8ccc-cccccccccccc
SELLER=11111111-1111-4111-8111-111111111111
BUYER=22222222-2222-4222-8222-222222222222
BUYER2=33333333-3333-4333-8333-333333333333
OUTSIDER=44444444-4444-4444-8444-444444444444
BLOCKED=55555555-5555-4555-8555-555555555555
RESTRICTED=66666666-6666-4666-8666-666666666666
ADMIN=77777777-7777-4777-8777-777777777777

q -f scripts/tests/live-auction-security/fixture.sql
q -f release-candidates/live-whip-security/0069_live_stream_whip_privacy.sql
q -f release-candidates/live-auction-security/0070_live_auction_server_guards.sql
q <<'SQL'
REVOKE ALL ON FUNCTION public.place_live_bid(uuid,numeric) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.finalize_auction_round(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.rearm_next_round(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.place_live_bid(uuid,numeric) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.finalize_auction_round(uuid) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rearm_next_round(uuid) TO authenticated,service_role;
SQL

reset_auction
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',20)" | grep -q '"ok": true'
q -At -c "SELECT current_bid,current_bidder_id FROM public.live_streams WHERE id='$A'" | grep -q "20|$BUYER"
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',20)" | grep -q '"duplicate": true'
q -At -c "SELECT count(*) FROM public.live_bids WHERE stream_id='$A'" | grep -qx '1'
expect_failure 'Bid must be at least' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',20.50)"
expect_failure 'Sellers cannot bid' q -c "SET ROLE authenticated; SET test.uid='$SELLER'; SELECT public.place_live_bid('$A',30)"
expect_failure 'restricted from bidding' q -c "SET ROLE authenticated; SET test.uid='$RESTRICTED'; SELECT public.place_live_bid('$A',30)"
expect_failure 'blocked from bidding here' q -c "SET ROLE authenticated; SET test.uid='$BLOCKED'; SELECT public.place_live_bid('$A',30)"
q -c "INSERT INTO public.orders(stream_id,buyer_id,payment_status) VALUES('$A','$BUYER','awaiting_payment')" >/dev/null
expect_failure 'Pay your pending order' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',30)"
q -c "DELETE FROM public.orders WHERE stream_id='$A'" >/dev/null

reset_auction
q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET current_bidder_id='$BUYER' WHERE id='$A'" >/dev/null
expect_failure 'Auction timer has not expired' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.finalize_auction_round('$A')"
expect_failure 'Auction timer has not expired' q -c "SET ROLE authenticated; SET test.uid='$ADMIN'; SELECT public.finalize_auction_round('$A')"
q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET ends_at=now()-interval '1 second' WHERE id='$A'" >/dev/null
expect_failure 'Only the seller, winning bidder, or admin can finalize' q -c "SET ROLE authenticated; SET test.uid='$OUTSIDER'; SELECT public.finalize_auction_round('$A')"
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.finalize_auction_round('$A')" | grep -q '"ok": true'
q -At -c "SELECT count(*) FROM public.orders WHERE stream_id='$A' AND buyer_id='$BUYER' AND amount=10" | grep -qx '1'
q -At -c "SELECT winner_id,winning_bid FROM public.live_streams WHERE id='$A'" | grep -q "$BUYER|10"
q -c "UPDATE public.live_streams SET ends_at=now()-interval '1 second' WHERE id='$A'" >/dev/null
q -At -c "SET ROLE authenticated; SET test.uid='$ADMIN'; SELECT public.finalize_auction_round('$A')" | grep -q '"ok": true'
printf 'Expired admin finalization authorized\n'
q -c "UPDATE public.live_streams SET ends_at=now()-interval '1 second' WHERE id='$A'" >/dev/null
q -At -c "SET ROLE authenticated; SET test.uid='$SELLER'; SELECT public.finalize_auction_round('$A')" | grep -q '"ok": true'
printf 'Expired seller finalization authorized\n'
reset_auction
q -c "SET ROLE authenticated; SET test.uid='$OUTSIDER'; SELECT public.place_live_bid('$A',20)" >/dev/null
q -At -c "SELECT current_bid,current_bidder_id FROM public.live_streams WHERE id='$A'" | grep -q "20|$OUTSIDER"
printf 'Cohost follows ordinary bidder authorization and has no special finalization rights\n'
reset_auction
q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET status='paused',ends_at=now()-interval '1 second',current_bidder_id='$BUYER' WHERE id='$A'" >/dev/null
expect_failure 'Only a live auction can be finalized' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.finalize_auction_round('$A')"

reset_auction
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.buy_live_auction_now('$A')" | grep -q '"instant_win": true'
q -At -c "SELECT count(*) FROM public.orders WHERE stream_id='$A' AND buyer_id='$BUYER' AND amount=100" | grep -qx '1'
q -At -c "SELECT count(*) FROM public.live_bids WHERE stream_id='$A' AND amount=100" | grep -qx '1'
q -At -c "SELECT winner_id,winning_bid,ends_at<=now() FROM public.live_streams WHERE id='$A'" | grep -q "$BUYER|100|t"
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.buy_live_auction_now('$A')" | grep -q '"already_finalized": true'
q -At -c "SELECT (SELECT count(*) FROM public.orders WHERE stream_id='$A'),(SELECT count(*) FROM public.live_bids WHERE stream_id='$A')" | grep -qx '1|1'
reset_auction
q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET current_bid=100,snipe_price=100 WHERE id='$A'" >/dev/null
expect_failure 'Current bid has reached the instant-win price' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.buy_live_auction_now('$A')"

for FLEX in bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb cccccccc-cccc-4ccc-8ccc-cccccccccccc; do
  q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET current_bidder_id='$BUYER',winner_id=NULL,quick_start_remaining=2,ends_at=now()-interval '3 minutes' WHERE id='$FLEX'" >/dev/null
  q -c "INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number) VALUES('$FLEX','$BUYER',20,0)" >/dev/null
  expect_failure 'Flex streams are social-only' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$FLEX',20)"
  q -c "DELETE FROM public.live_bids WHERE stream_id='$FLEX'" >/dev/null
  expect_failure 'Flex streams are social-only' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.buy_live_auction_now('$FLEX')"
  expect_failure 'Flex streams are social-only' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.finalize_auction_round('$FLEX')"
  expect_failure 'Flex streams are social-only' q -c "SET ROLE authenticated; SET test.uid='$SELLER'; SELECT public.rearm_next_round('$FLEX')"
done
expect_failure 'Flex streams are social-only' q -c "SET ROLE authenticated; SET test.uid='$OUTSIDER'; SELECT public.place_live_bid('$FLEX_MODE',1)"
printf 'Cohost Flex direct-RPC bypass denied\n'
SWEEP=$(q -At -c "SELECT public.sweep_stuck_auctions()")
printf 'Sweep aggregate: %s\n' "$SWEEP"
printf '%s' "$SWEEP" | python3 -c "import json,sys; value=json.load(sys.stdin); assert value == {'finalized':0,'rearmed':0,'errors':0}, value"
q -At -c "SELECT public.reconcile_auction_states()" | grep -qx '0'
q -At -c "SELECT (SELECT count(*) FROM public.orders WHERE stream_id IN ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc')),(SELECT count(*) FROM public.live_bids WHERE stream_id IN ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc'))" | grep -qx '0|0'

reset_auction
q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET ends_at=now()+interval '2 seconds',sudden_death_enabled=true WHERE id='$A'" >/dev/null
for AMOUNT in 20 30 40; do
  q -c "SET test.uid='$SELLER'; UPDATE public.live_streams SET ends_at=now()+interval '2 seconds' WHERE id='$A'" >/dev/null
  q -At -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',$AMOUNT)" | grep -q '"extended": true'
done
q -At -c "SELECT snipe_extends,sudden_death_active,ends_at>now() FROM public.live_streams WHERE id='$A'" | grep -qx '3|t|t'
q -At -c "SET ROLE authenticated; SET test.uid='$BUYER2'; SELECT public.place_live_bid('$A',50)" | grep -q '"sudden_death_win": true'
q -At -c "SELECT sudden_death_active FROM public.live_streams WHERE id='$A'" | grep -qx 'f'
q -At -c "SELECT count(*) FILTER(WHERE was_anti_snipe),count(*) FILTER(WHERE was_sudden_death) FROM public.live_bids WHERE stream_id='$A'" | grep -qx '3|1'

reset_auction
set +e
q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.place_live_bid('$A',20)" >"$D/concurrent1.log" 2>&1 & P1=$!
q -c "SET ROLE authenticated; SET test.uid='$BUYER2'; SELECT public.place_live_bid('$A',20)" >"$D/concurrent2.log" 2>&1 & P2=$!
wait $P1; S1=$?; wait $P2; S2=$?
set -e
if [ $((S1+S2)) -eq 0 ]; then echo 'FAIL concurrent identical bids both succeeded'; exit 1; fi
q -At -c "SELECT count(*),max(amount) FROM public.live_bids WHERE stream_id='$A'" | grep -qx '1|20'

reset_auction
set +e
q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT public.buy_live_auction_now('$A')" >"$D/instant1.log" 2>&1 & P1=$!
q -c "SET ROLE authenticated; SET test.uid='$BUYER2'; SELECT public.buy_live_auction_now('$A')" >"$D/instant2.log" 2>&1 & P2=$!
wait $P1; S1=$?; wait $P2; S2=$?
set -e
if [ $((S1+S2)) -eq 0 ]; then echo 'FAIL concurrent instant-win both succeeded'; exit 1; fi
q -At -c "SELECT (SELECT count(*) FROM public.orders WHERE stream_id='$A'),(SELECT count(*) FROM public.live_bids WHERE stream_id='$A'),max(winning_bid) FROM public.live_streams WHERE id='$A'" | grep -qx '1|1|100'

# Even a caller who sets the former GUC cannot trigger-trust direct writes.
reset_auction
q -c "SET ROLE authenticated; SET test.uid='$BUYER'; SELECT set_config('app.auction_rpc','on',true); UPDATE public.live_streams SET current_bid=100,current_bidder_id='$BUYER',ends_at=now(),snipe_price=NULL WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'" >/dev/null
DIRECT_ROW=$(q -At -c "SELECT current_bid,current_bidder_id,ends_at>now(),snipe_price FROM public.live_streams WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'")
printf 'Direct-write trigger result: %s\n' "$DIRECT_ROW"
printf '%s' "$DIRECT_ROW" | grep -q "100|$BUYER|t|100"
# The normal auction row has owner-only RLS, so the same non-owner write affects zero rows.
q -c "SET ROLE authenticated; SET test.uid='$BUYER'; UPDATE public.live_streams SET current_bid=100,current_bidder_id='$BUYER',ends_at=now(),snipe_price=NULL WHERE id='$A'" >/dev/null
q -At -c "SELECT current_bid,current_bidder_id IS NULL,ends_at>now(),snipe_price FROM public.live_streams WHERE id='$A'" | grep -qx '10|t|t|100'
expect_failure 'permission denied' q -c "SET ROLE authenticated; SET test.uid='$BUYER'; INSERT INTO public.orders(stream_id,buyer_id,amount) VALUES('$A','$BUYER',100)"

# Actual PostgREST HTTP checks with fixture-only JWTs.
cat >"$D/postgrest.conf" <<'CONF'
db-uri = "postgresql://postgres@127.0.0.1:55441/postgres?sslmode=disable"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "fixture-only-secret-at-least-32-characters"
server-port = 55442
CONF
nix shell nixpkgs#postgrest -c postgrest "$D/postgrest.conf" >"$D/postgrest.log" 2>&1 & PGRST_PID=$!
for i in $(seq 1 50); do if curl -fsS http://127.0.0.1:55442/ >/dev/null 2>&1; then break; fi; if ! kill -0 "$PGRST_PID" 2>/dev/null; then cat "$D/postgrest.log"; exit 1; fi; python3 -c 'import time;time.sleep(.1)'; done
TOKEN=$(python3 - <<'PY'
import base64,hashlib,hmac,json,time
secret=b'fixture-only-secret-at-least-32-characters'
def b64(x): return base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
h=b64({'alg':'HS256','typ':'JWT'}); p=b64({'role':'authenticated','sub':'22222222-2222-4222-8222-222222222222','exp':int(time.time())+3600})
sig=base64.urlsafe_b64encode(hmac.new(secret,f'{h}.{p}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode()
print(f'{h}.{p}.{sig}')
PY
)
http_code(){ curl -sS -o "$D/http.json" -w '%{http_code}' "$@"; }
reset_auction
CODE=$(http_code -X POST http://127.0.0.1:55442/rpc/place_live_bid -H 'Content-Type: application/json' -d "{\"_stream_id\":\"$A\",\"_amount\":20}")
[ "$CODE" = '401' ] || { echo "FAIL anonymous RPC HTTP $CODE"; cat "$D/http.json" "$D/postgrest.log"; exit 1; }
CODE=$(http_code -X POST http://127.0.0.1:55442/rpc/place_live_bid -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"_stream_id\":\"$A\",\"_amount\":20}")
[ "$CODE" = '200' ] || { echo "FAIL buyer RPC HTTP $CODE"; cat "$D/http.json" "$D/postgrest.log"; exit 1; }
CODE=$(http_code -X POST http://127.0.0.1:55442/rpc/finalize_auction_round -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"_stream_id\":\"$A\"}")
[ "$CODE" = '400' ] || { echo "FAIL early finalize HTTP $CODE"; exit 1; }
grep -q 'Auction timer has not expired' "$D/http.json"
CODE=$(http_code -X PATCH "http://127.0.0.1:55442/live_streams?id=eq.$A" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d "{\"current_bid\":999,\"current_bidder_id\":\"$BUYER\",\"ends_at\":\"2020-01-01T00:00:00Z\",\"snipe_price\":null}")
[ "$CODE" = '200' ] || { echo "FAIL non-owner RLS write HTTP $CODE"; exit 1; }
[ "$(cat "$D/http.json")" = '[]' ] || { echo 'FAIL non-owner RLS write changed a row'; cat "$D/http.json"; exit 1; }
q -At -c "SELECT current_bid,current_bidder_id,ends_at>now(),snipe_price FROM public.live_streams WHERE id='$A'" | grep -q "20|$BUYER|t|100"
printf 'Authenticated non-owner direct PostgREST auction write affected zero rows\n'
CODE=$(http_code -X POST http://127.0.0.1:55442/orders -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"stream_id\":\"$A\",\"buyer_id\":\"$BUYER\",\"amount\":100}")
[ "$CODE" = '403' ] || { echo "FAIL direct order HTTP $CODE"; exit 1; }
reset_auction
CODE=$(http_code -X POST http://127.0.0.1:55442/rpc/buy_live_auction_now -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"_stream_id\":\"$A\"}")
[ "$CODE" = '200' ] || { echo "FAIL instant RPC HTTP $CODE"; cat "$D/http.json"; exit 1; }
grep -Eq '"instant_win":[[:space:]]*true' "$D/http.json"
printf 'PASS normal/denied/duplicate/concurrent bids; anti-snipe/sudden death; atomic/idempotent/concurrent instant-win; expiry/admin/nonparticipant finalization; all Flex paths; direct table and PostgREST HTTP denials.\n'
