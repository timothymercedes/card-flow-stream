#!/usr/bin/env bash
# Picture and store design updates in the Community Feed: rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database and its files are never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); for d in "$NAME" security-order-addresses member-account-sync community-activity media-history; do cp -r "$HERE/../$d" "$W/"; done
  chown -R 1000:1000 "$W"; chmod 755 "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
for base in member-account-sync community-activity media-history; do $P --single-transaction -f ../$base/schema.sql >/dev/null; done
$P -f setup.sql
# The four steps exactly as they run live, then proof that they are the live ones.
$P -f live-functions.sql
$P -c "create trigger store_design_announce after insert or update on public.store_appearance for each row execute function public.store_design_announce()"
HASHES="select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('publish_community_activity','community_activity_current','community_activity_preference','store_design_announce')"
$P -c "select chk('the four replaced steps match the live database before the change', \$\$$HASHES\$\$, '$(cat live-hashes.txt)')" >/dev/null
# harness-post grants everything to every role; put back what the live database grants for the server-only steps.
GRANTS="revoke all on function public.publish_community_activity(uuid,text,uuid,text,text) from public, anon, authenticated; revoke all on public.member_media_history from anon, authenticated; grant select on public.member_media_history to authenticated; revoke insert, update, delete on public.store_events from anon, authenticated;"
$P -c "$GRANTS"
$P -f scenarios-before.sql >/dev/null
$P --single-transaction -f schema.sql; $P --single-transaction -f schema.sql
$P -c "$GRANTS"
$P -f scenarios.sql >/dev/null
$P -f scenarios-backfill.sql >/dev/null
$P -f recovery.sql
$P -c "select chk('the switch-off puts back exactly the four live steps', \$\$$HASHES\$\$, '$(cat live-hashes.txt)')" >/dev/null
$P -f scenarios-recovery.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
[ "$($P -At -c 'select count(*) from t_results where not ok')" = 0 ]
