#!/usr/bin/env bash
# Local Pickup Protection + Compensation Wallet + Seller Debt + Verification Fund on a throwaway local Postgres.
# Never touches the shared database. Base = payout protection, envelope release and the live pickup codes (0191).
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
export APP_ROOT="${APP_ROOT:-$ROOT}"
if [ -n "${APP_TEST:-}" ] && [ -z "${PGRST_BIN:-}" ]; then export PGRST_BIN="$(nix shell nixpkgs#postgrest -c sh -c 'command -v postgrest')"; fi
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
hashes(){ psql -X -Atc "select p.proname||' '||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('register_pickup_order','pickup_handoff_status','confirm_pickup_handoff','assert_payout_within_available_balance') order by 1"; }
snap(){ psql -X -At > "$1" <<'SQL'
select 'fn '||p.oid::regprocedure::text||' '||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'
union all select 'col '||table_name||'.'||column_name||' '||data_type||' '||coalesce(column_default,'')||' '||is_nullable from information_schema.columns where table_schema='public'
union all select 'trg '||c.relname||' '||t.tgname||' '||md5(pg_get_triggerdef(t.oid))||' '||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
union all select 'pol '||tablename||' '||policyname||' '||md5(coalesce(qual,'')||coalesce(with_check,'')||cmd||roles::text) from pg_policies where schemaname='public'
union all select 'grant '||table_name||' '||grantee||' '||privilege_type from information_schema.table_privileges where table_schema='public'
order by 1
SQL
LC_ALL=C sort -o "$1" "$1"; }
q -f $S/payout-isolated/harness.sql
q -c "ALTER TABLE orders ADD COLUMN carrier text, ADD COLUMN shipping_amount numeric DEFAULT 0, ADD COLUMN label_transaction_id text, ADD COLUMN carrier_delivered_at timestamptz, ADD COLUMN payout_hold_reason text" 2>/dev/null || true
q -c "ALTER TABLE profiles ADD COLUMN id_status text NOT NULL DEFAULT 'none'"
q -c "CREATE TABLE IF NOT EXISTS public.payout_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, amount_cents integer NOT NULL, status text NOT NULL DEFAULT 'requested', created_at timestamptz DEFAULT now()); CREATE TABLE IF NOT EXISTS public.account_holds(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, status text, balance_owed_cents bigint DEFAULT 0)"
q -f "$HERE/base-assert-payout.sql"
q -c "CREATE TRIGGER trg_payout_within_balance BEFORE INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION assert_payout_within_available_balance()"
q -c "CREATE TABLE IF NOT EXISTS public.listings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text, price numeric)"
# Columns the live orders and listings tables already have (stock, commission, card-processing and payment references).
q -c "ALTER TABLE listings ADD COLUMN IF NOT EXISTS image_url text, ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS sold_count integer NOT NULL DEFAULT 0; ALTER TABLE orders ADD COLUMN IF NOT EXISTS listing_id uuid, ADD COLUMN IF NOT EXISTS quantity integer DEFAULT 1, ADD COLUMN IF NOT EXISTS item_image_url text, ADD COLUMN IF NOT EXISTS commission_amount numeric, ADD COLUMN IF NOT EXISTS buyer_processing_fee_cents integer DEFAULT 0, ADD COLUMN IF NOT EXISTS final_charged_total_cents integer, ADD COLUMN IF NOT EXISTS paid_at timestamptz, ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text, ADD COLUMN IF NOT EXISTS ship_name text, ADD COLUMN IF NOT EXISTS ship_address text, ADD COLUMN IF NOT EXISTS ship_city text, ADD COLUMN IF NOT EXISTS ship_zip text"
q -f $S/payout-isolated/migration.sql >/dev/null
q -f $S/envelope-release/migration.sql >/dev/null
q -f ../local-pickup/schema.sql >/dev/null
{ if diff <(hashes) live-hashes.txt >/dev/null; then echo "PASS: the pickup steps and the withdrawal rule this replaces are exactly the ones running live"; else echo "FAIL: base differs from live"; fi
  snap "$D/pre"
  q -f schema.sql >/dev/null
  q -f schema.sql >/dev/null   # repeatable
  snap "$D/post"
  LOST=$(comm -23 "$D/pre" "$D/post" | grep -vE "^fn (pickup_handoff_status|confirm_pickup_handoff|assert_payout_within_available_balance)\(" || true)
  [ -s "$D/pre" ] && [ -z "$LOST" ] && echo "PASS: every step, column, trigger, rule and permission that existed before is unchanged ($(wc -l < "$D/pre") items; only the two handover steps and the withdrawal rule differ)" || { echo "FAIL: existing structure changed"; echo "$LOST" | head -5; }
  [ "$(comm -13 "$D/pre" "$D/post" | grep -cE "^(trg|pol) " || true)" = "$(comm -13 "$D/pre" "$D/post" | grep -cE "^trg (pickup_tax_ledger|pickup_checkout_refunds|pickup_identity_events|compensation_ledger|verification_fund_ledger|order_pickup_events|seller_debt_recoveries|pickup_penalty_collections|pickup_protection_settings_history) " || true)" ] && echo "PASS: no trigger or access rule is added to any existing table (orders, payouts, shipping, listings untouched)" || echo "FAIL: a trigger or rule was added to an existing table"
  q -f "${SCEN:-scenarios.sql}" -f races-setup.sql 2>&1 | grep -E "PASS|FAIL|ERROR" | sed -E "s/^.*NOTICE:  //"
  bash races.sh
  # Optional: load the complete public ZIP and city list (AREAS_TSV from load-areas.sh) and look real places up in it.
  if [ -n "${AREAS_TSV:-}" ] && [ -f "${AREAS_TSV:-}" ]; then
    q -c "DELETE FROM pickup_area_lookup WHERE id IS NOT NULL" -c "\\copy pickup_area_lookup(kind,code,name,state,latitude,longitude,search_key,weight) FROM '$AREAS_TSV'"
    [ "$(psql -X -Atc "select (select count(*) from pickup_area_lookup where kind='zip') > 33000 and (select count(*) from pickup_area_lookup where kind='city') > 30000 and (select label from pickup_area_find('buffalo') limit 1)='Buffalo, NY' and (select label from pickup_area_find('14216'))='ZIP 14216' and (select label from pickup_area_find('los angeles, ca') limit 1)='Los Angeles, CA' and (select count(*) from pickup_area_find('spring'))=8 and (select abs(latitude-42.95)<0.1 from pickup_area_find('14216'))")" = "t" ] && echo "PASS: the complete public list loads ($(psql -X -Atc "select count(*) from pickup_area_lookup") areas) and finds real ZIP codes and cities, larger same-named city first" || echo "FAIL: complete area list"
  fi
  # The app's own server code, run against this rehearsed database through a private data service (never the shared one).
  if [ -n "${APP_TEST:-}" ]; then
    JWT=rehearsal-only-secret-rehearsal-only-secret-0123456789
    q -c "GRANT USAGE ON SCHEMA public TO service_role, anon, authenticated; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role; ALTER ROLE service_role BYPASSRLS"
    PGRST_DB_URI="postgres://postgres@/postgres?host=$D&port=55462" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$JWT" PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=55463 "$PGRST_BIN" >"$D/pgrst.log" 2>&1 & PGRST_PID=$!
    for i in $(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:55463/ && break; sleep 0.25; done
    (cd "$APP_ROOT" && PICKUP_TEST_URL=http://127.0.0.1:55463 PICKUP_TEST_JWT_SECRET="$JWT" bun run release-candidates/local-pickup-protection/app-flow.ts 2>&1 | grep -E "PASS|FAIL|rror" | head -80) || echo "FAIL: the app flow did not run"
    # checkout-e2e.sh pays a real Test Mode checkout against this same database while it is up.
    if [ -n "${PICKUP_HOLD:-}" ]; then echo "$JWT" > "$PICKUP_HOLD/ready"; for i in $(seq 1 900); do [ -f "$PICKUP_HOLD/done" ] && break; sleep 1; done; grep -E "PASS|FAIL|rror" "$PICKUP_HOLD/checkout.out" || echo "FAIL: checkout: no result"; fi
    kill $PGRST_PID 2>/dev/null || true
  fi
  # Production switch-off keeps every record
  FP(){ psql -X -Atc "select (select count(*) from order_pickup_details)||'/'||(select count(*) from order_pickup_events)||'/'||(select coalesce(sum(available_delta),0) from compensation_ledger)||'/'||(select coalesce(sum(amount_cents-recovered_cents),0) from seller_debts)||'/'||(select coalesce(sum(amount_cents),0) from verification_fund_ledger)||'/'||(select count(*) from order_pickup_cases)||'/'||(select count(*) from pickup_strikes)"; }
  B=$(FP); q -f recovery.sql
  [ "$B" = "$(FP)" ] && echo "PASS: switching off keeps every record ($B)" || echo "FAIL: switch-off changed records"
  [ "$(psql -X -Atc "select not has_function_privilege('service_role','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') and not has_function_privilege('service_role','public.register_pickup_order(uuid)','EXECUTE') and has_function_privilege('service_role','public.confirm_pickup_handoff(uuid,uuid,text)','EXECUTE') and not (select enabled from pickup_protection_settings)")" = "t" ] && echo "PASS: after switch-off no new pickup can start, but paid pickups can still complete" || echo "FAIL: switch-off entry points are wrong"
  q -f recovery-undo.sql
  [ "$(psql -X -Atc "select has_function_privilege('service_role','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') and not has_function_privilege('authenticated','public.pickup_begin(uuid,bigint,bigint,text,timestamptz)','EXECUTE') and not (select enabled from pickup_protection_settings)")" = "t" ] && echo "PASS: undo reopens the server steps only and leaves the programme off" || echo "FAIL: undo"
  psql -X -q -c "select 1" >/dev/null
  if psql -X -q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then echo "FAIL: destructive rollback ran with records present"; else echo "PASS: destructive rollback is refused while records exist"; fi
  PGOPTIONS="-c rehearsal.allow_destroy=yes" q -f rollback.sql >/dev/null 2>&1
  q -f ../local-pickup/schema.sql >/dev/null; q -f base-assert-payout.sql
  if diff <(hashes) live-hashes.txt >/dev/null; then echo "PASS: rehearsal rollback restores the live steps exactly, including the withdrawal rule"; else echo "FAIL: rollback did not restore live steps"; fi
} 2>&1 | tee "$D/out"
if grep -qE "FAIL|ERROR" "$D/out"; then echo "REHEARSAL FAILED"; exit 1; fi
echo "$(grep -c PASS "$D/out") CHECKS PASSED"
