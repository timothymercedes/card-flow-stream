#!/usr/bin/env bash
# Broadcast viewer statistics: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/broadcast-analytics"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/broadcast-analytics/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
# The live presence table has a primary key on (stream_id, user_id) and members write only their own row; the
# structure copy carries neither, so both are put in place here (read from the shared database Dec 19 2026).
$P -c "do \$d\$ begin if not exists (select 1 from pg_constraint where conrelid = 'public.live_stream_presence'::regclass and contype = 'p') then alter table public.live_stream_presence add primary key (stream_id, user_id); end if; end \$d\$"
$P -f setup.sql
$P -c "create table t_before as select (select count(*) from live_streams) streams, (select md5(string_agg(id::text || status || coalesce(ended_at::text, ''), ',' order by id)) from live_streams) fp"
$P -f schema.sql; $P -f schema.sql
# harness-post grants everything to every role; put back exactly what the package grants.
$P -c "revoke all on public.broadcast_stats_settings, public.live_stream_attendance, public.live_stream_stats from anon, authenticated; revoke all on function public.record_stream_attendance() from public, anon, authenticated; revoke all on function public.record_stream_guest() from public, anon, authenticated; revoke all on function public.broadcast_viewer_stats(uuid) from public, anon; grant execute on function public.broadcast_viewer_stats(uuid) to authenticated"
$P -c "insert into t_results(name, ok, got) select 'running the package twice keeps one recording start date', count(*) = 1, count(*)::text from broadcast_stats_settings"
$P -c "select pg_sleep(1.2)" >/dev/null
$P -f scenarios.sql >/dev/null
# Two viewers arriving at the same moment are both counted in the highest number.
$P -c "delete from live_stream_presence where stream_id = '00000000-0000-0000-0000-0000000000e2'"
for u in b1 b2 b3; do $P -c "insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000$u', '$u')" & done; wait
$P -c "insert into t_results(name, ok, got) select 'three viewers arriving together give a highest number of three', peak_viewers = 3, peak_viewers::text from live_stream_stats where stream_id = '00000000-0000-0000-0000-0000000000e2'"
$P -c "insert into t_results(name, ok, got) select 'no show was changed by the package or by recording', b.streams = (select count(*) from live_streams) and b.fp = (select md5(string_agg(id::text || status || coalesce(ended_at::text, ''), ',' order by id)) from live_streams), 'checked' from t_before b"
# A broken statistics table must never stop a viewer from joining.
$P -c "alter table public.live_stream_stats rename to live_stream_stats_gone"
$P -c "select t('a viewer can still join when the statistics cannot be written', '00000000-0000-0000-0000-0000000000b3', \$\$insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e1', auth.uid(), 'v3') on conflict (stream_id, user_id) do update set last_seen_at = now() - interval '2 minutes' returning 1\$\$, '1')" >/dev/null
$P -c "alter table public.live_stream_stats_gone rename to live_stream_stats"
if $Q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses while records exist', false, 'it ran')"; else $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses while records exist', true, 'refused')"; fi
$P -c "create table t_kept as select (select count(*) from live_stream_attendance) a, (select count(*) from live_stream_stats) s"
$P -f recovery.sql
$P -c "select t('after the switch-off a host can no longer read the totals', '00000000-0000-0000-0000-0000000000a1', \$\$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')::text\$\$, 'ERROR:%permission denied%')" >/dev/null
$P -c "delete from live_stream_presence where stream_id = '00000000-0000-0000-0000-0000000000e2'; insert into live_stream_presence (stream_id, user_id, username) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000b1', 'b1')"
$P -c "insert into t_results(name, ok, got) select 'the switch-off keeps every record and records nothing new', k.a = (select count(*) from live_stream_attendance) and k.s = (select count(*) from live_stream_stats), 'checked' from t_kept k"
$P -f recovery-undo.sql
$P -c "select t('switching back on restores the host''s read', '00000000-0000-0000-0000-0000000000a1', \$\$select broadcast_viewer_stats('00000000-0000-0000-0000-0000000000e1')->>'recorded'\$\$, 'true')" >/dev/null
$P -c "delete from public.live_stream_attendance; delete from public.live_stream_stats"; $P -f rollback.sql
$P -c "insert into t_results(name, ok, got) select 'empty rehearsal rollback removes the tables and both triggers', to_regclass('public.live_stream_attendance') is null and not exists (select 1 from pg_trigger where tgname in ('record_stream_attendance','record_stream_guest')), 'checked'"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
