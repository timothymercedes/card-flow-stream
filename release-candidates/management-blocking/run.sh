#!/usr/bin/env bash
# Personal blocking apart from official management access: rehearsal on a throwaway local Postgres.
# The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/management-access" "$W/management-blocking"; cp "$HERE"/../management-access/*.sql "$W/management-access/"; cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W/management-blocking/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/management-blocking/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
P="psql -X -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
(cd ../management-access && $P -f harness.sql && $P -f schema.sql)
$P -f setup.sql
HASHES="select string_agg(p.proname || ' ' || md5(p.prosrc), E'\n' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('comm_users_blocked','social_users_unblocked','staff_auth_code_valid','staff_code_unlocked','user_blocks_protect_admins')"
GOT=$($P -At -c "$HASHES"); WANT=$(cat live-hashes.txt)
$P -c "insert into t_results(name, ok, got) values ('the rehearsal starts from the blocking and staff-area steps exactly as they run live', \$a\$$GOT\$a\$ = \$a\$$WANT\$a\$, \$a\$$GOT\$a\$)"
$P -c "select t('B0 before the change a member cannot block a staff member (the live rule)', null, \$q\$select run_as('00000000-0000-0000-0000-000000000011', 'insert into user_blocks (blocker_id, blocked_id) values (''00000000-0000-0000-0000-000000000011'', ''00000000-0000-0000-0000-00000000000a'')')\$q\$, 'ERROR')" >/dev/null
$P -c "select t('B00 and before the change the official account could be blocked (the gap this closes)', null, \$q\$select run_as('00000000-0000-0000-0000-000000000012', 'insert into user_blocks (blocker_id, blocked_id) values (''00000000-0000-0000-0000-000000000012'', ''00000000-0000-0000-0000-0000000000ff'')')\$q\$, '1')" >/dev/null
$P -c "delete from user_blocks"
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok) values ('the package applies twice without error', true)"
$P -f scenarios.sql >/dev/null
$P -f recovery.sql
$P -f scenarios-recovery.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
