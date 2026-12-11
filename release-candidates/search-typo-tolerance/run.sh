#!/usr/bin/env bash
# Typo-tolerant search rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
P="psql -X -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
HASH="select p.proname || ' ' || md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'search_marketplace'"
$P -f harness.sql
WANT=$(cat live-hashes.txt)
$P -c "insert into t_results(name, ok) values ('the rehearsal starts from the Marketplace search exactly as it runs live', \$a\$$($P -At -c "$HASH")\$a\$ = \$a\$$WANT\$a\$)"
$P -c "select t('before: a misspelled search finds nothing', \$\$select titles(search_marketplace('charzard'))\$\$, '(none) [0]')" >/dev/null
$P -f schema.sql; $P -f schema.sql
$P -f scenarios.sql >/dev/null
$P -f rollback.sql
$P -c "insert into t_results(name, ok) values ('undo puts the search back exactly as it runs live', \$a\$$($P -At -c "$HASH")\$a\$ = \$a\$$WANT\$a\$)"
$P -c "select t('after undo every ordinary search still answers as before', \$\$select count(*) filter (where search_marketplace(q, dept, filters) = answer) || '/' || count(*) from t_live\$\$, '15/15')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
