#!/usr/bin/env bash
# Account deactivation rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
P="psql -X -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
HASHES="select string_agg(p.proname || ' ' || md5(p.prosrc), E'\n' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('search_public_profiles','search_users')"
$P -f harness.sql
GOT=$($P -At -c "$HASHES"); WANT=$(cat live-hashes.txt)
$P -c "insert into t_results(name, ok) values ('the rehearsal starts from the two member searches exactly as they run live', \$a\$$GOT\$a\$ = \$a\$$WANT\$a\$)"
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok) values ('the package applies twice without error', true)"
$P -f scenarios.sql >/dev/null
$P -f recovery.sql
GOT=$($P -At -c "$HASHES")
$P -c "insert into t_results(name, ok) values ('switch-off puts both member searches back exactly as they run live', \$a\$$GOT\$a\$ = \$a\$$WANT\$a\$)"
$P -f scenarios-recovery.sql >/dev/null
$P -f schema.sql; $P -f recovery-undo.sql
$P -c "select t('applies cleanly again after a switch-off and deactivation works again', 'service', \$\$select account_deactivate('00000000-0000-0000-0000-0000000000c1') ->> 'ok'\$\$, 'true')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
