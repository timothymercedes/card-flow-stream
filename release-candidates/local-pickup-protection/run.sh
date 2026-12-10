#!/usr/bin/env bash
# Local Pickup Protection + Compensation Wallet + Seller Debt + Verification Fund on a throwaway local Postgres.
# Never touches the shared database. Base = payout protection, envelope release and the live pickup codes (0191).
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); mkdir -p "$W/release-candidates" "$W/scripts"
  cp -r "$HERE" "$ROOT/release-candidates/local-pickup" "$W/release-candidates/"; cp -r "$ROOT/scripts/payout-isolated" "$ROOT/scripts/envelope-release" "$W/scripts/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/release-candidates/local-pickup-protection/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; S=../../scripts
D=$(mktemp -d); export PGHOST=$D PGPORT=55462 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55462 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
hashes(){ psql -X -Atc "select p.proname||' '||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('register_pickup_order','pickup_handoff_status','confirm_pickup_handoff') order by 1"; }
q -f $S/payout-isolated/harness.sql
q -c "ALTER TABLE orders ADD COLUMN carrier text, ADD COLUMN shipping_amount numeric DEFAULT 0, ADD COLUMN label_transaction_id text, ADD COLUMN carrier_delivered_at timestamptz, ADD COLUMN payout_hold_reason text" 2>/dev/null || true
q -c "ALTER TABLE profiles ADD COLUMN id_status text NOT NULL DEFAULT 'none'"
q -f $S/payout-isolated/migration.sql >/dev/null
q -f $S/envelope-release/migration.sql >/dev/null
q -f ../local-pickup/schema.sql >/dev/null
{ if diff <(hashes) live-hashes.txt >/dev/null; then echo "PASS: the three pickup steps this replaces are exactly the ones running live"; else echo "FAIL: base differs from live"; fi
  q -f schema.sql >/dev/null
  q -f schema.sql >/dev/null   # repeatable
  q -f "${SCEN:-scenarios.sql}" 2>&1 | grep -E "PASS|FAIL|ERROR" | sed -E "s/^.*NOTICE:  //"
  # Production switch-off keeps every record
  FP(){ psql -X -Atc "select (select count(*) from order_pickup_details)||'/'||(select count(*) from order_pickup_events)||'/'||(select coalesce(sum(available_delta),0) from compensation_ledger)||'/'||(select coalesce(sum(amount_cents-recovered_cents),0) from seller_debts)||'/'||(select coalesce(sum(amount_cents),0) from verification_fund_ledger)||'/'||(select count(*) from order_pickup_cases)||'/'||(select count(*) from pickup_strikes)"; }
  B=$(FP); q -f recovery.sql
  [ "$B" = "$(FP)" ] && echo "PASS: switching off keeps every record ($B)" || echo "FAIL: switch-off changed records"
  [ "$(psql -X -Atc "select has_function_privilege('service_role','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') or has_function_privilege('service_role','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE') or (select enabled from pickup_protection_settings)")" = "f" ] && echo "PASS: after switch-off nothing can start or complete a pickup" || echo "FAIL: switch-off left an entry point"
  q -f recovery-undo.sql
  [ "$(psql -X -Atc "select has_function_privilege('service_role','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') and not has_function_privilege('authenticated','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') and not (select enabled from pickup_protection_settings)")" = "t" ] && echo "PASS: undo reopens the server steps only and leaves the programme off" || echo "FAIL: undo"
  psql -X -q -c "select 1" >/dev/null
  if psql -X -q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then echo "FAIL: destructive rollback ran with records present"; else echo "PASS: destructive rollback is refused while records exist"; fi
  PGOPTIONS="-c rehearsal.allow_destroy=yes" q -f rollback.sql >/dev/null 2>&1
  q -f ../local-pickup/schema.sql >/dev/null
  if diff <(hashes) live-hashes.txt >/dev/null; then echo "PASS: rehearsal rollback restores the three live steps exactly"; else echo "FAIL: rollback did not restore live steps"; fi
} 2>&1 | tee "$D/out"
! grep -qE "FAIL|ERROR" "$D/out"; echo "$(grep -c PASS "$D/out") CHECKS PASSED"
