#!/usr/bin/env bash
# Rehearses the Dec 16 launch fixes (profile social links, account-kept Management shortcuts, bid pause while the
# host's broadcast is down) on a throwaway local Postgres built from the structure-only snapshot.
# The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -f setup.sql
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
sqlcheck "before: the two bidding steps in the rehearsal are byte-for-byte the ones live today" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('place_live_bid','buy_live_auction_now')" "$(cat live-hashes.txt)"
FINGER="select md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('report_broadcast_health','live_bidding_paused','live_bids_broadcast_guard')),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || cmd || coalesce(qual,'') || coalesce(with_check,''), ',' order by schemaname, tablename, policyname) from pg_policies),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal and tgname <> 'trg_live_bids_broadcast_guard'),'')) || md5(coalesce((select string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname <> 'live_broadcast_health'),''))"
ROWS="select md5(coalesce((select string_agg(id::text || amount::text || bidder_id::text, ',' order by id) from public.live_bids),'')) || md5((select string_agg(id::text || current_bid::text || coalesce(current_bidder_id::text,'') || status || coalesce(ends_at::text,''), ',' order by id) from public.live_streams)) || md5(coalesce((select string_agg(user_id::text || kind || payload::text, ',' order by user_id, kind) from public.member_synced_state),'')) || md5((select string_agg(user_id::text || username || bio, ',' order by user_id) from public.personal_social_identities))"
BEFORE=$($P -At -c "$FINGER"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "PASS sql  every existing step, rule, trigger and table permission is unchanged" || { echo "FAIL existing structure changed"; exit 1; }
sqlcheck "existing bids, shows, saved preferences and identities are untouched" "$ROWS" "$ROWS0"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo "PASS sql  applying the change a second time is harmless"
sqlcheck "guests cannot report a broadcast" "select has_function_privilege('anon', 'public.report_broadcast_health(uuid,text)', 'EXECUTE')" "f"
sqlcheck "browsers cannot read or write the broadcast register" "select has_table_privilege('authenticated', 'public.live_broadcast_health', 'SELECT') or has_table_privilege('authenticated', 'public.live_broadcast_health', 'INSERT') or has_table_privilege('anon', 'public.live_broadcast_health', 'SELECT')" "f"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got = _expect);
END $f$;
SQL
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from public.t_results order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
echo "PASS $($P -At -c 'select count(*) from public.t_results') exact database assertions"
# Switch-off keeps every record and lets bids through again; switching back on restores the pause.
ROWS1=$($P -At -c "$ROWS"); N1=$($P -At -c "select count(*) from public.live_broadcast_health")
$P -v ON_ERROR_STOP=1 --single-transaction -f recovery.sql
sqlcheck "switch-off: no record removed" "select count(*) from public.live_broadcast_health" "$N1"
sqlcheck "switch-off: bids, shows, preferences and identities untouched" "$ROWS" "$ROWS1"
$P -v ON_ERROR_STOP=1 -c "select public.t('switch-off: a bid goes through while the broadcast is marked down', 'authenticated', 'bbbbbbbb-0000-4000-8000-0000000000bb', \$\$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 90)->>'ok')\$\$, 'true')" >/dev/null
$P -v ON_ERROR_STOP=1 --single-transaction -f recovery-undo.sql
$P -v ON_ERROR_STOP=1 -c "select public.t('switched back on: bids are refused again', 'authenticated', 'cccccccc-0000-4000-8000-0000000000cc', \$\$select (public.place_live_bid('50000000-0000-4000-8000-000000000001', 95)->>'ok')\$\$, 'ERROR: Bidding is paused while the host''s video reconnects. Earlier bids are safe.')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from public.t_results where name like 'switch%' order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
echo "ALL PASS"
