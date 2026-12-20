#!/usr/bin/env bash
# Permanent picture deletion records: rehearsal on a throwaway local Postgres built from the structure-only copy of
# the live database. The shared database and its files are never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/photo-deletion-records"; cp -r "$HERE/../media-history" "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups bash "$W/photo-deletion-records/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses; M=../media-history
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f $M/setup.sql; $P -f $M/schema.sql
$P -f schema.sql; $P -f schema.sql
# harness-post grants everything to every role; put back exactly what the packages grant.
$P -c "revoke all on public.member_media_history from anon, authenticated, service_role; grant select on public.member_media_history to authenticated; grant all on public.member_media_history to service_role; revoke all on function public.recover_member_media() from public, anon, authenticated; revoke all on function public.set_member_media_visibility(uuid, text) from public, anon; grant execute on function public.set_member_media_visibility(uuid, text) to authenticated; grant select on storage.objects to service_role"
$P -f scenarios.sql >/dev/null
if $Q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses while deletion records exist', false, 'it ran')"; else $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses while deletion records exist', true, 'refused')"; fi
$P -f recovery.sql
$P -c "insert into t_results(name, ok, got) select 'the switch-off keeps every deletion record', count(*) = 4, count(*)::text from member_media_deletions"
$P -c "select t('after the switch-off the server no longer runs the deletion step', null, \$\$select delete_member_media('00000000-0000-0000-0000-0000000000a1', gen_random_uuid())::text\$\$, 'ERROR:%permission denied%')" >/dev/null
$P -f recovery-undo.sql
$P -c "select t('switched back on, a deleted picture is refused again', null, \$\$insert into member_media_history (user_id, kind, bucket, object_path) values ('00000000-0000-0000-0000-0000000000a1', 'profile_picture', 'avatars', '00000000-0000-0000-0000-0000000000a1/avatar-1.jpg') returning '1'\$\$, 'NONE')" >/dev/null
$Q -c "truncate public.member_media_deletions"; $P -f rollback.sql
$P -c "insert into t_results(name, ok, got) select 'empty rehearsal rollback removes the table and leaves the history', to_regclass('public.member_media_deletions') is null and to_regclass('public.member_media_history') is not null, coalesce(to_regclass('public.member_media_deletions')::text, 'gone')"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
