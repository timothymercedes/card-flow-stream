#!/usr/bin/env bash
# Rehearsal of the Jan 1 2027 operational repairs on throwaway local PostgreSQL only, built from the structure
# snapshot and the verified offer harness. The shared database is never contacted; nothing is installed anywhere.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
SRC="$(cd "$(dirname "$0")" && pwd)"; HERE="$SRC/../offer-payment-windows"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$SRC" "$HERE" "$HERE/../security-order-addresses" "$HERE/../master-platform" "$HERE/../platform-corrections" "$HERE/../negotiation-window" "$HERE/../unpaid-win-recovery" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/operational-repairs-jan1/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; MP=../master-platform; PC=../platform-corrections; NW=../negotiation-window
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
q="psql -X -h $D -U postgres -d postgres -q"; P="$q -v ON_ERROR_STOP=1"
$P -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $q -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $q -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -f $S/snapshot-orders-rules.sql; $P -f $S/harness-post.sql
$P -c "CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END \$f\$;"
$P -f $MP/setup.sql
for f in $MP/schema/*.sql; do $P -f "$f"; done
$P -f $MP/seed/01_people_and_vault.sql >/dev/null; $P -f $MP/seed/07_offers_payment.sql >/dev/null
$P --single-transaction -f $PC/offers.sql; $P --single-transaction -f $NW/schema.sql
$P --single-transaction -f schema.sql
$P -f scenarios-offers.sql >/dev/null
$P -c "TRUNCATE public.t_results RESTART IDENTITY"   # the offer harness's own checks are not part of this rehearsal's count
$P -f "$SRC/setup.sql"
# The functions exactly as they run on the app today.
$P -f "$SRC/live-functions.sql"
hash() { $P -At -c "select md5(pg_get_functiondef('$1'::regprocedure))"; }
while IFS='=' read -r sig h; do
  case "$sig" in \#*|"") continue;; public.seller_request_withdrawal*) continue;; esac
  $P -c "INSERT INTO public.t_results(name, ok) VALUES ('rehearsed copy is identical to the live step: ${sig}', '$(hash "$sig")' = '${h}')"
done < "$SRC/live-hashes.txt"
FP="select md5(coalesce(string_agg(md5((to_jsonb(o) - 'ship_address_revision')::text), ',' ORDER BY o.id), '')) from public.orders o where o.id::text like '00000000-0000-0000-0000-0000000071%'"
$P -f "$SRC/fixtures.sql" >/dev/null
$P -f "$SRC/scenarios-before.sql" >/dev/null
BEFORE=$($P -At -c "$FP")
$P --single-transaction -f "$SRC/schema.sql"; $P --single-transaction -f "$SRC/schema.sql"   # twice: repeat-safe
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('applying the change rewrote no existing order (fingerprint of the fixture orders)', '$($P -At -c "$FP")' = '${BEFORE}')"
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('applying the change left the live withdrawal eligibility step untouched', '$(hash 'public.is_seller_verified(uuid)')' = '$(grep is_seller_verified "$SRC/live-hashes.txt" | cut -d= -f2)')"
$P -f "$SRC/scenarios.sql" >/dev/null

# Two sessions at once: the buyer's correction is saved while the seller's postage claim waits on the same order.
O=00000000-0000-0000-0000-000000007130
R=$($P -At -c "select ship_address_revision from public.orders where id='$O'")
( $P -c "BEGIN; UPDATE public.orders SET ship_address='9 New St' WHERE id='$O' AND label_purchase_started_at IS NULL; SELECT pg_sleep(2); COMMIT;" >/dev/null ) &
sleep 0.7
CLAIMED=$($P -At -c "WITH c AS (UPDATE public.orders SET label_purchase_started_at = now() WHERE id='$O' AND label_purchase_started_at IS NULL AND tracking_number IS NULL AND ship_address_revision = $R RETURNING 1) SELECT count(*) FROM c")
wait
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('RACE 1 correction in flight, claim waits then is refused (claimed rows: ${CLAIMED})', '${CLAIMED}' = '0')"
$P -c "INSERT INTO public.t_results(name, ok) SELECT 'RACE 1 the corrected address stands and no postage lock is left behind', ship_address = '9 New St' AND label_purchase_started_at IS NULL FROM public.orders WHERE id='$O'"
R=$($P -At -c "select ship_address_revision from public.orders where id='$O'")
( $P -c "BEGIN; UPDATE public.orders SET label_purchase_started_at = now() WHERE id='$O' AND label_purchase_started_at IS NULL AND ship_address_revision = $R; SELECT pg_sleep(2); COMMIT;" >/dev/null ) &
sleep 0.7
SAVED=$($P -At -c "WITH c AS (UPDATE public.orders SET ship_address='77 Late Ave' WHERE id='$O' AND label_purchase_started_at IS NULL AND tracking_number IS NULL RETURNING 1) SELECT count(*) FROM c")
wait
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('RACE 2 claim in flight, correction waits then is refused (saved rows: ${SAVED})', '${SAVED}' = '0')"
$P -c "INSERT INTO public.t_results(name, ok) SELECT 'RACE 2 the label is bought for the address the claim saw', ship_address = '9 New St' AND ship_address_revision = $R FROM public.orders WHERE id='$O'"

# Isolated-only withdrawal test step: refused where real payout accounts exist, works on a test copy.
S5=00000000-0000-0000-0000-000000000005; S8=00000000-0000-0000-0000-000000000008
LIVE_ELIG=$(grep is_seller_verified "$SRC/live-hashes.txt" | cut -d= -f2)
tt() { $P -c "SELECT public.t(\$n\$$1\$n\$, 'service_role', NULL, \$q\$$2\$q\$, '$3')" >/dev/null; }
$P -c "INSERT INTO public.stripe_accounts(seller_id, stripe_account_id, charges_enabled, payouts_enabled, details_submitted) VALUES ('$S8','acct_real_fixture', true, true, true)"
if $q -v ON_ERROR_STOP=1 -f "$SRC/isolated-only/test-withdrawal-eligibility.sql" >/dev/null 2>"$D/iso.err"; then REFUSED=no; else REFUSED=yes; fi
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('I.1 the test-only withdrawal step refuses a database that holds a real enabled payout account', '${REFUSED}' = 'yes' AND '$(hash 'public.is_seller_verified(uuid)')' = '${LIVE_ELIG}')"
$P -c "DELETE FROM public.stripe_accounts WHERE stripe_account_id = 'acct_real_fixture'"
$P -c "INSERT INTO public.stripe_test_accounts(seller_id, stripe_account_id, charges_enabled, payouts_enabled, details_submitted) VALUES ('$S5','acct_test_ready', true, true, true), ('$S8','acct_test_unfinished', true, false, true)"
tt 'I.2 with the live rule a test payout account does not count (the refusal the sealed run recorded)' "SELECT public.is_seller_verified('$S5')::text" false
tt 'I.2b and a withdrawal request is refused for identity, exactly as on the app' "WITH i AS (INSERT INTO public.payout_requests(user_id, amount_cents) VALUES ('$S5', 500) RETURNING status) SELECT status::text FROM i" 'ERROR: Stripe identity verification required%'
$P -f "$SRC/isolated-only/test-withdrawal-eligibility.sql"
tt 'I.3 on a test copy a fully enabled TEST payout account may request a withdrawal' "SELECT public.is_seller_verified('$S5')::text" true
tt 'I.4 an unfinished test payout account still may not' "SELECT public.is_seller_verified('$S8')::text" false
tt 'I.5 the withdrawal request passes the identity step; every other rule still judges it' "WITH i AS (INSERT INTO public.payout_requests(user_id, amount_cents) VALUES ('$S5', 500) RETURNING status) SELECT 'identity step passed: ' || status::text FROM i" '%'
$P -c "INSERT INTO public.t_results(name, ok) SELECT 'I.5b that answer is not the identity refusal', name NOT ILIKE '%identity verification%' FROM public.t_results WHERE name LIKE 'I.5 %'"
$P -c "INSERT INTO public.stripe_accounts(seller_id, stripe_account_id, charges_enabled, payouts_enabled, details_submitted) VALUES ('$S8','acct_real_appears', true, true, true)"
tt 'I.6 the moment a real enabled payout account exists, test accounts stop counting again' "SELECT public.is_seller_verified('$S5')::text || '|' || public.is_seller_verified('$S8')::text" 'false|true'
$P -c "DELETE FROM public.stripe_accounts WHERE stripe_account_id = 'acct_real_appears'"

# Undo: the earlier release step is back byte for byte, and no record is removed.
COUNT=$($P -At -c "select count(*) from public.orders")
$P -f "$SRC/live-functions.sql"   # the test-only eligibility step is removed first, as on a real copy
$P --single-transaction -f "$SRC/rollback.sql"
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('UNDO the release step is identical to the live one again', '$(hash 'public.release_accepted_offer(uuid,uuid,text,text)')' = '$(grep release_accepted_offer "$SRC/live-hashes.txt" | cut -d= -f2)')"
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('UNDO removed no order', '$($P -At -c "select count(*) from public.orders")' = '${COUNT}')"
$P -c "INSERT INTO public.t_results(name, ok) SELECT 'UNDO the stamp and the counter triggers are gone, the default is 0.05 again, stamped rates stay', (SELECT count(*) FROM pg_trigger WHERE tgname IN ('a1_orders_stamp_selling_rate','zzzzzzzz_orders_address_revision')) = 0 AND (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='commission_rate') = '0.05' AND (SELECT commission_rate FROM public.orders WHERE id = '00000000-0000-0000-0000-000000007121') = 0.05"
$P --single-transaction -f "$SRC/schema.sql"
$P -c "INSERT INTO public.t_results(name, ok) SELECT 'the change applies cleanly again after an undo', count(*) = 2 FROM pg_trigger WHERE tgname IN ('a1_orders_stamp_selling_rate','zzzzzzzz_orders_address_revision')"

echo '== Operational repairs, Jan 1 2027 (database level)'
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
