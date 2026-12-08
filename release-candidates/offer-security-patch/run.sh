#!/usr/bin/env bash
# Rehearses the standalone eleven-part security patch (offers, bids, giveaway draws, tips, insurance claims, giveaway redraws, prize wheel,
# cancellation requests, receipts, giveaway prize orders) on a throwaway local Postgres built from the
# structure-only snapshot of the live database (real columns and functions, no live rows). The shared database
# is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" ONLY="${ONLY:-}" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END \$f\$;"
$P -v ON_ERROR_STOP=1 -f setup.sql
$P -v ON_ERROR_STOP=1 -f seed.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f break-wheel-setup.sql
$M -f scenarios-before.sql >/dev/null
POL="select (select md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual,'') || coalesce(with_check,''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public' and tablename in ('spin_wheels','wheel_slots','wheel_spins','order_cancellations','receipts','orders','giveaways','giveaway_entries','offers','listing_bids','stream_tips','insurance_claims')) || (select md5(string_agg(pg_get_triggerdef(oid), '|' order by tgrelid::regclass::text, tgname)) from pg_trigger where not tgisinternal and tgrelid in ('public.spin_wheels'::regclass,'public.wheel_slots'::regclass,'public.wheel_spins'::regclass,'public.order_cancellations'::regclass,'public.receipts'::regclass,'public.orders'::regclass,'public.giveaways'::regclass,'public.offers'::regclass,'public.listing_bids'::regclass,'public.stream_tips'::regclass,'public.insurance_claims'::regclass))"
POL_BEFORE=$($P -At -c "$POL")
$P -v ON_ERROR_STOP=1 -f 01_offers_browser_guard.sql
$P -v ON_ERROR_STOP=1 -f 02_listing_bids_browser_guard.sql
$P -v ON_ERROR_STOP=1 -f 03_giveaways_server_draw.sql
$P -v ON_ERROR_STOP=1 -f 04_stream_tips_browser_guard.sql
$P -v ON_ERROR_STOP=1 -f 05_insurance_claims_browser_guard.sql
# The two functions part 10 replaces are, in this rehearsal, byte-for-byte the ones on the live site (fingerprints read from the live database on Dec 8 2026).
LIVE="orders_guard_client_insert=f68c12ec75fd0cd3811571f3f0defa35 create_giveaway_order=043ad4c504f0dc1037c22a0e8df81c6a spin_wheels_restrict_viewer_update=5c19f41cef2866b110014f81cf4df7e2 notify_user=cf5fbb7b603ac953bcbc4c492b805abe security_break_reveal_guard=875b08e423ee2f1d219bd9763d200e29 security_break_identity_guard=6d284a1c802403be0fef0f8c0e2108db"
hashes() { for pair in $LIVE; do f=${pair%%=*}; h=${pair##*=}; got=$($P -At -c "select md5(pg_get_functiondef(oid)) from pg_proc where proname = '$f' and pronamespace = 'public'::regnamespace")
  $P -c "INSERT INTO public.t_results(name, ok) VALUES ('$1 $f is byte-for-byte the live function -> ' || '$got', '$got' = '$h')" >/dev/null; done; }
hashes "LIVE.before"
$P -v ON_ERROR_STOP=1 -f 06_giveaway_redraws.sql
$P -v ON_ERROR_STOP=1 -f 07_prize_wheel_server_spin.sql
$P -v ON_ERROR_STOP=1 -f 08_order_cancellations_browser_guard.sql
$P -v ON_ERROR_STOP=1 -f 09_receipts_browser_guard.sql
$P -v ON_ERROR_STOP=1 -f 10_giveaway_prize_orders.sql
$P -v ON_ERROR_STOP=1 -f 11_break_wheel_server_draw.sql
$M -f scenarios-break-wheel.sql >/dev/null
$M -f scenarios-after.sql >/dev/null
$M -f scenarios-after-2.sql >/dev/null
. ./races.sh
. ./break-wheel-races.sh
# Every record written while the patch was on, fingerprinted row by row, must be identical after the undo.
ROWS="select md5(coalesce(string_agg(x, '|' order by x), '')) from (select 'r' || t::text x from public.giveaway_redraw_requests t union all select 'a' || t::text from public.giveaway_redraw_approvers t union all select 'd' || t::text from public.wheel_spin_draws t union all select 'p' || t::text from public.giveaway_prize_orders t union all select 's' || t::text from public.wheel_spins t union all select 'o' || t::text from public.orders t union all select 'g' || t::text from public.giveaways t union all select 'c' || t::text from public.order_cancellations t union all select 'e' || t::text from public.receipts t union all select 'f' || t::text from public.offers t union all select 'b' || t::text from public.listing_bids t union all select 'l' || t::text from public.audit_log t union all select 'n' || t::text from public.notifications t union all select 'bw' || t::text from public.break_wheel_draws t union all select 'cm' || t::text from public.chat_messages t union all select 'ls' || t::text from public.live_streams t union all select 'bs' || t::text from public.break_slots t) q"
ROWS_BEFORE=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery.sql >/dev/null
ROWS_DISABLED=$($P -At -c "$ROWS")
$P -c "INSERT INTO public.t_results(name,ok) VALUES ('RECOVERY every record remains identical after secure feature-disable', '$ROWS_BEFORE' = '$ROWS_DISABLED')" >/dev/null
$M -c "SELECT public.t('RECOVERY spin entry point is closed', 'authenticated', '00000000-0000-0000-0000-000000000005', \$q\$SELECT public.spin_break_wheel('00000000-0000-0000-0000-00000000ba04',gen_random_uuid())\$q\$, 'ERROR: permission denied%');
SELECT public.t('RECOVERY browser result edits remain refused', 'authenticated', '00000000-0000-0000-0000-000000000005', \$q\$UPDATE public.live_streams SET break_wheel_last_winner_username='tampered' WHERE id='00000000-0000-0000-0000-00000000ba04' RETURNING id\$q\$, 'ERROR: Break results%');" >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql >/dev/null
$P -c "INSERT INTO public.t_results(name,ok) VALUES ('RECOVERY.UNDO spin grant restored to authenticated only', has_function_privilege('authenticated','public.spin_break_wheel(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('anon','public.spin_break_wheel(uuid,uuid)','EXECUTE'))" >/dev/null
$P -v ON_ERROR_STOP=1 -c "SET pullbid.rehearsal = 'on'" -f rollback.sql >/dev/null
ROWS_AFTER=$($P -At -c "$ROWS"); POL_AFTER=$($P -At -c "$POL")
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('UNDO.rows every record in 17 tables is identical, row for row, before and after the undo', '$ROWS_BEFORE' = '$ROWS_AFTER' AND length('$ROWS_BEFORE') = 32)" >/dev/null
$P -c "INSERT INTO public.t_results(name, ok) VALUES ('UNDO.rules the row rules and triggers on these tables are identical to the ones before the patch (the removed wheel rule and trigger are back word for word)', '$POL_BEFORE' = '$POL_AFTER' AND length('$POL_BEFORE') = 64)" >/dev/null
hashes "UNDO.after"
$M -f scenarios-rollback.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results ${ONLY:+where not ok} order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
