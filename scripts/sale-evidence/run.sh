#!/usr/bin/env bash
# Live Sale evidence rules on a throwaway local Postgres. Never connects to the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/sale-evidence/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
q -f harness.sql
q -f migration.sql
q -f scenarios.sql
echo "== rollback =="; q -f rollback.sql
q -c "select t('X1 rollback removes only the evidence objects; all nine orders remain unchanged', not exists (select 1 from pg_class where relname like 'live_sale_%' or relname = 'live_capture_settings') and not exists (select 1 from pg_proc where proname like 'live_evidence_%') and (select count(*) = 9 from orders))"
echo "ALL CHECKS PASSED"
