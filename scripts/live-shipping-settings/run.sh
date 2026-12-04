#!/usr/bin/env bash
# Persistent Live shipping settings on a throwaway local Postgres. Never connects to the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/live-shipping-settings/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/live-shipping-settings; H=scripts/live-shipping-settings
MIG="${1:-$RC/migration.sql}"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@" 2>&1 | sed -E "s/^(psql:[^ ]+ )?NOTICE:  //" | sed '/^$/d'; }
q -f $H/harness.sql
q -f "$MIG"
q -f $H/scenarios.sql
echo "== rollback =="; q -f $RC/rollback.sql
q -c "select t('R1 rollback removed the triggers and kept every order, its shipping amount and its recorded copy', not exists (select 1 from pg_trigger where tgname in ('zz_orders_snapshot_live_shipping','live_streams_apply_saved_shipping','orders_shipping_snapshot_locked')) and (select count(*) = 9 and count(shipping_settings_snapshot) = 7 from orders))"
q -c "insert into live_streams (id, seller_id) values ('30000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000051'); select t('R2 after rollback a new show is created exactly as today (no shipping filled in)', (select shipping_method is null from live_streams where id = '30000000-0000-4000-8000-000000000009'))"
echo "ALL CHECKS PASSED"
