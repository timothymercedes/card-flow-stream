#!/usr/bin/env bash
# Isolated verification of release-candidates/live-auction-security/live_stream_guard_v2.sql.
# Starts a throwaway PostgreSQL cluster in a temp dir; never uses the project's database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE DATABASE_URL SUPABASE_DB_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
CAND="$ROOT/release-candidates/live-auction-security/live_stream_guard_v2.sql"
ROLLBACK="$ROOT/release-candidates/live-auction-security/live_stream_guard_v2_rollback.sql"
T=$(mktemp -d); PORT=55451
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
PGRST_PID=''
cleanup(){ [ -n "$PGRST_PID" ] && kill "$PGRST_PID" 2>/dev/null || true; as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
echo "PostgreSQL $(psqlx -d postgres -Atc 'show server_version') — disposable cluster at $T (no shared database)"

python3 "$ROOT/scripts/tests/live-auction-security/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
for DB in baseline candidate; do
  psqlx -d postgres -c "CREATE DATABASE $DB"
  psqlx -d $DB -f "$T/fixture.sql" >/dev/null
  GUARD_DSN="host=$T port=$PORT dbname=$DB user=postgres" python3 "$ROOT/scripts/tests/live-auction-security/guard_tests.py" seed
done
echo "live_streams columns in fixture: $(psqlx -d candidate -Atc "select count(*) from information_schema.columns where table_schema='public' and table_name='live_streams'")"

GUARD_DSN="host=$T port=$PORT dbname=baseline user=postgres" python3 "$ROOT/scripts/tests/live-auction-security/guard_tests.py" baseline

echo; echo "== Applying candidate (exact file) =="
psqlx -d candidate -f "$CAND"
psqlx -d candidate -Atc "select 'trigger function security: '||case when prosecdef then 'DEFINER' else 'INVOKER' end from pg_proc where oid='public.live_streams_restrict_bidder_update()'::regprocedure"
GUARD_DSN="host=$T port=$PORT dbname=candidate user=postgres" python3 "$ROOT/scripts/tests/live-auction-security/guard_tests.py" candidate

echo; echo "== PostgREST HTTP checks (real JWT verification) =="
SECRET='fixture-only-secret-at-least-32-characters-long'
cat > "$T/pgrst.conf" <<CONF
db-uri = "postgresql://authenticator@127.0.0.1:$PORT/candidate?sslmode=disable"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-port = 55452
CONF
if timeout 300 nix shell nixpkgs#postgrest -c true 2>/dev/null; then
  nix shell nixpkgs#postgrest -c postgrest "$T/pgrst.conf" >"$T/pgrst.log" 2>&1 & PGRST_PID=$!
  for i in $(seq 1 100); do curl -fsS http://127.0.0.1:55452/ >/dev/null 2>&1 && break; python3 -c 'import time;time.sleep(.1)'; done
  jwt(){ python3 - "$1" "$2" "$3" <<'PY'
import base64,hashlib,hmac,json,sys,time
sec,role,sub=sys.argv[1].encode(),sys.argv[2],sys.argv[3]
b=lambda x: base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
h=b({'alg':'HS256','typ':'JWT'}); c={'role':role,'exp':int(time.time())+600}
if sub: c['sub']=sub
p=b(c); s=base64.urlsafe_b64encode(hmac.new(sec,f'{h}.{p}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode()
print(f'{h}.{p}.{s}')
PY
  }
  A=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
  SELLER=$(jwt "$SECRET" authenticated 11111111-1111-4111-8111-111111111111)
  BUYER=$(jwt "$SECRET" authenticated 22222222-2222-4222-8222-222222222222)
  SERVICE=$(jwt "$SECRET" service_role '')
  FORGED=$(jwt 'not-the-project-secret-but-32-chars-long!!' service_role '')
  H=0; F=0
  http(){ local name="$1" want="$2"; shift 2; local got; got=$(curl -sS -o "$T/r.json" -w '%{http_code}' "$@"); if [ "$got" = "$want" ]; then H=$((H+1)); echo "PASS  $name [HTTP $got]"; else F=$((F+1)); echo "FAIL  $name: HTTP $got (want $want) $(head -c 300 "$T/r.json")"; fi; }
  psqlx -d candidate -c "SET session_replication_role=replica; DELETE FROM live_bids WHERE stream_id='$A'; DELETE FROM orders WHERE stream_id='$A'; UPDATE live_streams SET status='live',current_bid=10,current_bidder_id=NULL,winner_id=NULL,winning_bid=NULL,winner_username=NULL,ends_at=now()+interval '60 seconds',round_number=0 WHERE id='$A'" >/dev/null
  U="http://127.0.0.1:55452"
  http "H1 anonymous cannot change a show" 401 -X PATCH "$U/live_streams?id=eq.$A" -H 'Content-Type: application/json' -d '{"current_bid":1}'
  http "H2 buyer places a bid through the RPC" 200 -X POST "$U/rpc/place_live_bid" -H "Authorization: Bearer $BUYER" -H 'Content-Type: application/json' -d "{\"_stream_id\":\"$A\",\"_amount\":11}"
  http "H3 seller cannot assign a different bidder" 403 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $SELLER" -H 'Content-Type: application/json' -d '{"current_bidder_id":"33333333-3333-4333-8333-333333333333"}'
  http "H4 seller cannot assign a winner" 403 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $SELLER" -H 'Content-Type: application/json' -d '{"winner_id":"22222222-2222-4222-8222-222222222222","winning_bid":11,"winner_username":"buyer"}'
  http "H5 seller cannot change the held bid" 403 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $SELLER" -H 'Content-Type: application/json' -d '{"current_bid":999}'
  http "H6 seller presentation change still works mid-round" 204 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $SELLER" -H 'Content-Type: application/json' -d '{"chat_slow_mode_sec":3}'
  http "H7 buyer direct write matches zero rows (RLS)" 200 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $BUYER" -H 'Prefer: return=representation' -H 'Content-Type: application/json' -d '{"current_bid":999}'
  [ "$(cat "$T/r.json")" = "[]" ] && { H=$((H+1)); echo "PASS  H7 body is []"; } || { F=$((F+1)); echo "FAIL  H7 body $(cat "$T/r.json")"; }
  http "H8 token signed with another secret is rejected" 401 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $FORGED" -H 'Content-Type: application/json' -d '{"title":"x"}'
  http "H9 set_config is not callable over the API" 404 -X POST "$U/rpc/set_config" -H "Authorization: Bearer $BUYER" -H 'Content-Type: application/json' -d '{"setting_name":"request.jwt.claims","new_value":"{\"role\":\"service_role\"}","is_local":true}'
  http "H10 service role maintenance write works" 204 -X PATCH "$U/live_streams?id=eq.$A" -H "Authorization: Bearer $SERVICE" -H 'Content-Type: application/json' -d '{"title":"maintenance"}'
  STATE=$(psqlx -d candidate -Atc "select current_bid::text||'|'||current_bidder_id||'|'||coalesce(winner_id::text,'none') from live_streams where id='$A'")
  [ "$STATE" = "11|22222222-2222-4222-8222-222222222222|none" ] && { H=$((H+1)); echo "PASS  H-state after HTTP attacks: $STATE"; } || { F=$((F+1)); echo "FAIL  H-state $STATE"; }
  echo "http: $H passed, $F failed"; [ "$F" = 0 ] || exit 1
else
  echo "NOT RUN: PostgREST binary unavailable in this sandbox"
fi

echo; echo "== Rollback rehearsal =="
psqlx -d candidate -f "$ROLLBACK"
OUT=$(psqlx -d candidate -Atc "SET ROLE authenticated; SELECT set_config('request.jwt.claims','{\"sub\":\"33333333-3333-4333-8333-333333333333\",\"role\":\"authenticated\"}',true); SELECT public.place_live_bid('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 500)" 2>&1 || true)
echo "$OUT" | grep -q 'has no field "cf_live_input_id"' && echo "PASS  rollback restores the prior definitions exactly (original defect returns)" || { echo "FAIL  rollback: $OUT"; exit 1; }
psqlx -d candidate -Atc "select count(*) from pg_proc where proname='buy_live_auction_now'" | grep -qx 0 && echo "PASS  rollback removes buy_live_auction_now"
psqlx -d candidate -f "$CAND" && echo "PASS  candidate re-applies cleanly after rollback"
echo; echo "ALL ISOLATED CHECKS COMPLETE"
