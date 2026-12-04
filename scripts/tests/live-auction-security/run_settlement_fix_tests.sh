#!/usr/bin/env bash
# Isolated verification of release-candidates/live-auction-security/settlement-fixes/settlement_fixes_v1.sql
# layered on live_stream_guard_v2.sql. Starts a throwaway PostgreSQL cluster in a temp dir;
# never uses the project's database (all PG*/DB env vars are unset first).
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE="$ROOT/scripts/tests/live-auction-security"
RC="$ROOT/release-candidates/live-auction-security"
V2="$RC/live_stream_guard_v2.sql"; V2RB="$RC/live_stream_guard_v2_rollback.sql"
FIX="$RC/settlement-fixes/settlement_fixes_v1.sql"; FIXRB="$RC/settlement-fixes/settlement_fixes_v1_rollback.sql"
SNAP="$RC/settlement-fixes/live_snapshot_2026-12-03"
T=$(mktemp -d); PORT=55461
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$T"; fi
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
as_pg initdb -D "$T/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
as_pg pg_ctl -D "$T/data" -o "-k $T -p $PORT -c listen_addresses=127.0.0.1" -l "$T/pg.log" start -w >/dev/null
cleanup(){ as_pg pg_ctl -D "$T/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
psqlx(){ psql -X -q -v ON_ERROR_STOP=1 -h "$T" -p "$PORT" -U postgres "$@"; }
dsn(){ echo "host=$T port=$PORT dbname=$1 user=postgres"; }
echo "PostgreSQL $(psqlx -d postgres -Atc 'show server_version') — disposable cluster at $T (no shared database)"

python3 "$HERE/gen_guard_fixture.py" "$ROOT" > "$T/fixture.sql"
for DB in v2only candidate; do
  psqlx -d postgres -c "CREATE DATABASE $DB"
  psqlx -d $DB -f "$T/fixture.sql" >/dev/null
  psqlx -d $DB -f "$HERE/settlement_overlay.sql" >/dev/null
  # Routines whose live definition (Dec 3) differs from, or is absent in, the Nov 12 snapshot.
  for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d $DB -f "$SNAP/$f.sql" >/dev/null; done
  psqlx -d $DB -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
  GUARD_DSN="$(dsn $DB)" python3 "$HERE/guard_tests.py" seed
  psqlx -d $DB -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
  psqlx -d $DB -f "$V2"
done
echo "live_streams columns in fixture: $(psqlx -d candidate -Atc "select count(*) from information_schema.columns where table_schema='public' and table_name='live_streams'")"

GUARD_DSN="$(dsn v2only)" python3 "$HERE/settlement_fix_tests.py" reproduce

echo; echo "== Applying settlement_fixes_v1.sql (exact file) on top of Guard V2 =="
psqlx -d candidate -f "$FIX"
GUARD_DSN="$(dsn candidate)" python3 "$HERE/settlement_fix_tests.py" fixes

echo; echo "== Regression: full Guard V2 suite re-run with the fixes applied =="
GUARD_DSN="$(dsn candidate)" GUARD_WITH_SETTLEMENT_FIXES=1 python3 "$HERE/guard_tests.py" candidate | grep -E 'S-ADM|passed|FAIL' | cut -c1-200

echo; echo "== Camera-security 0069B probe: Guard V2 + fixes with live_streams.cf_whip_url removed =="
python3 - "$RC" <<'PY'
import hashlib, sys
rc = sys.argv[1]
b = open(rc + '/../live-whip-security/0069B_public_whip_retirement.sql').read()
exp = b[b.index('$reviewed_body$') + 15:b.rindex('$reviewed_body$')]
def body(path):
    t = open(path).read(); a = t.index('CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update('); a = t.index('AS $function$', a) + 13
    return t[a:t.index('$function$;', a)]
for label, path in (("today's trigger (rollback file)", rc + '/live_stream_guard_v2_rollback.sql'), ('Guard V2', rc + '/live_stream_guard_v2.sql'), ('Guard V2 + fixes', rc + '/settlement-fixes/settlement_fixes_v1.sql')):
    x = body(path)
    print(f"INFO  0069B pinned trigger text vs {label}: {'IDENTICAL' if x == exp else 'DIFFERENT -> 0069B would abort at its definition check'}; mentions cf_whip_url: {'cf_whip_url' in x}")
PY
psqlx -d postgres -c "CREATE DATABASE whipdrop"
psqlx -d whipdrop -f "$T/fixture.sql" >/dev/null 2>&1; psqlx -d whipdrop -f "$HERE/settlement_overlay.sql" >/dev/null
for f in has_role apply_live_stream_safety record_stream_minutes set_order_auction_number; do psqlx -d whipdrop -f "$SNAP/$f.sql" >/dev/null; done
psqlx -d whipdrop -c "CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number()"
GUARD_DSN="$(dsn whipdrop)" python3 "$HERE/guard_tests.py" seed
psqlx -d whipdrop -c "INSERT INTO auth.users(id) SELECT id FROM public.profiles"
psqlx -d whipdrop -f "$V2"; psqlx -d whipdrop -f "$FIX"
psqlx -d whipdrop -c "ALTER TABLE public.live_streams DROP COLUMN cf_whip_url RESTRICT" && echo "PASS  cf_whip_url dropped with RESTRICT: no guard, settlement or fix object depends on it"
GUARD_DSN="$(dsn whipdrop)" python3 "$HERE/settlement_fix_tests.py" fixes | grep -E 'passed|FAIL' | sed 's/^/with the column removed, settlement-fix suite -> /'
psqlx -d whipdrop -c "DELETE FROM public.audit_logs"
# One V2 check writes the removed column itself, so it cannot apply here; any other failure aborts.
W=$(GUARD_DSN="$(dsn whipdrop)" GUARD_WITH_SETTLEMENT_FIXES=1 python3 "$HERE/guard_tests.py" candidate || true)
echo "$W" | grep -E '^candidate:' | sed 's/^/with the column removed, Guard V2 suite -> /'
NF=$(echo "$W" | grep -c '^FAIL  ' || true); NX=$(echo "$W" | grep -c '^FAIL  L17 seller cannot change protected field cf_whip_url: wrong error: column "cf_whip_url" of relation "live_streams" does not exist' || true)
# Since Dec 4 the V2 suite skips that check itself when the column is gone, so zero failures is the normal result.
if [ "$NF" = 0 ]; then echo "PASS  every V2 check passes with the column removed"
elif [ "$NF" = 1 ] && [ "$NX" = 1 ]; then echo "PASS  the single non-passing V2 check is the one that writes the removed column (not applicable once it is gone)"
else echo "$W" | grep '^FAIL  '; exit 1; fi

echo; echo "== Rollback rehearsal 1: clean rollback (no same-price orders present) =="
psqlx -d candidate -c "SET session_replication_role=replica; DELETE FROM public.orders"
psqlx -d candidate -f "$FIXRB"
psqlx -d candidate -Atc "select 'objects after rollback: column='||(select count(*) from information_schema.columns where table_name='orders' and column_name='auction_round')||' round_index='||(select count(*) from pg_indexes where indexname='uq_orders_stream_auction_round')||' trigger='||(select count(*) from pg_trigger where tgname='trg_orders_auction_round_guard')||' release_fn='||(select count(*) from pg_proc where proname='account_deletion_release_bidder')||' legacy_index='||(select indexdef from pg_indexes where indexname='uq_orders_stream_winner_bid')"
python3 - "$V2" "$T" "$PORT" <<'PY'
import hashlib, re, subprocess, sys
v2 = open(sys.argv[1]).read()
bad = 0
for name, sig in (('live_streams_restrict_bidder_update','()'),('finalize_auction_round','(uuid)'),('buy_live_auction_now','(uuid)')):
    a = v2.index(f'CREATE OR REPLACE FUNCTION public.{name}('); a = v2.index('AS $function$', a) + 13; b = v2.index('$function$;', a)
    want = hashlib.md5(v2[a:b].encode()).hexdigest()
    got = subprocess.check_output(['psql','-X','-At','-h',sys.argv[2],'-p',sys.argv[3],'-U','postgres','-d','candidate','-c',
          f"select md5(prosrc) from pg_proc where oid='public.{name}{sig}'::regprocedure"]).decode().strip()
    print(('PASS' if want == got else 'FAIL') + f"  rollback restores {name} byte-for-byte to the Guard V2 definition"); bad += want != got
sys.exit(bad)
PY
for f in sweep_inactive_streams apply_live_stream_safety; do
  psqlx -d candidate -Atc "select pg_get_functiondef('public.$f'::regproc)" | diff -q - "$SNAP/$f.sql" >/dev/null && echo "PASS  rollback restores $f byte-for-byte to the live Dec 3 definition" || { echo "FAIL  $f differs after rollback"; exit 1; }
done
# The V2 suite assumes an empty audit trail for its own show (it was written for a fresh database).
psqlx -d candidate -c "DELETE FROM public.audit_logs"
GUARD_DSN="$(dsn candidate)" python3 "$HERE/guard_tests.py" candidate | grep -E 'passed|FAIL' | sed 's/^/after rollback, unmodified Guard V2 suite -> /'
GUARD_DSN="$(dsn candidate)" python3 "$HERE/settlement_fix_tests.py" after_rollback
psqlx -d candidate -c "SET session_replication_role=replica; DELETE FROM public.orders"
psqlx -d candidate -f "$FIX" && echo "PASS  fixes re-apply cleanly after rollback"

echo; echo "== Rollback rehearsal 2: rollback while same-price orders exist (data preserved) =="
GUARD_DSN="$(dsn candidate)" python3 "$HERE/settlement_fix_tests.py" make_same_price_orders
BEFORE=$(psqlx -d candidate -Atc "select count(*)||' orders, md5 '||md5(string_agg(id::text||amount::text||coalesce(auction_round::text,''),',' order by id)) from public.orders")
psqlx -d candidate -f "$FIXRB" 2>&1 | grep -o 'ROLLBACK PARTIAL[^.]*' | head -1
AFTER=$(psqlx -d candidate -Atc "select count(*)||' orders, md5 '||md5(string_agg(id::text||amount::text||coalesce(auction_round::text,''),',' order by id)) from public.orders")
[ "$BEFORE" = "$AFTER" ] && echo "PASS  partial rollback leaves every order untouched ($AFTER)" || { echo "FAIL  orders changed: $BEFORE -> $AFTER"; exit 1; }

echo; echo "== Rollback rehearsal 3: fixes rollback, then Guard V2 rollback, returns to today's definitions =="
psqlx -d candidate -c "SET session_replication_role=replica; DELETE FROM public.orders"
psqlx -d candidate -f "$FIXRB" >/dev/null 2>&1; psqlx -d candidate -f "$V2RB"
psqlx -d candidate -Atc "select 'after completing the rollback: column='||(select count(*) from information_schema.columns where table_name='orders' and column_name='auction_round')||' legacy_index='||(select indexdef from pg_indexes where indexname='uq_orders_stream_winner_bid')"
psqlx -d candidate -c "SET session_replication_role=replica; DELETE FROM live_bids; UPDATE live_streams SET status='live', is_active=true, current_bid=10, current_bidder_id=NULL, winner_id=NULL, winning_bid=NULL, winner_username=NULL, ends_at=now()+interval '60 seconds' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'"
OUT=$(psqlx -d candidate -Atc "SET ROLE authenticated; SELECT set_config('request.jwt.claims','{\"sub\":\"33333333-3333-4333-8333-333333333333\",\"role\":\"authenticated\"}',true); SELECT public.place_live_bid('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 500)" 2>&1 || true)
echo "$OUT" | grep -q 'has no field "cf_live_input_id"' && echo "PASS  both rollbacks in order restore today's definitions (original bidding defect returns)" || { echo "FAIL  $OUT"; exit 1; }
echo; echo "ALL ISOLATED CHECKS COMPLETE"
