#!/usr/bin/env bash
# Shipping provider switches: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/shipping-providers"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/shipping-providers/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f setup.sql
$P -f schema.sql; $P -f schema.sql
# harness-post grants everything to every role; put back exactly what the package grants.
$P -c "revoke all on public.shipping_provider_settings, public.shipping_provider_settings_history from public, anon, authenticated, service_role; grant select on public.shipping_provider_settings, public.shipping_provider_settings_history to service_role; revoke all on function public.set_shipping_provider_enabled(uuid, text, boolean, text) from public, anon, authenticated; grant execute on function public.set_shipping_provider_enabled(uuid, text, boolean, text) to service_role"
$P -f scenarios.sql >/dev/null
if $Q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when changes are recorded', false, 'it ran')"; else $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when changes are recorded', true, 'refused')"; fi
$P -f recovery.sql
$P -c "select t('after switch-off the Owner change is refused', null, \$\$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'easypost', false, 'after switch-off')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select t('after switch-off the server still reads the switches', null, \$\$select string_agg(provider || '=' || enabled::text, ',' order by provider) from shipping_provider_settings\$\$, 'easypost=true,shippo=true')" >/dev/null
$P -c "select t('switch-off keeps every history line', null, \$\$select count(*)::text from shipping_provider_settings_history\$\$, '2')" >/dev/null
$P -f recovery-undo.sql
$P -c "select t('switching back on lets the Owner change again', null, \$\$select coalesce(set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'easypost', false, 'Primary paused')::text, 'done')\$\$, '%')" >/dev/null
$P -c "select t('existing orders are unchanged at the end', null, \$\$select (t_fp() = (select v from t_keep where k = 'orders_before'))::text\$\$, 'true')" >/dev/null
$P -c "delete from public.shipping_provider_settings_history"
$P -f rollback.sql
$P -c "insert into t_results(name, ok, got) select 'empty rehearsal rollback removes both tables', to_regclass('public.shipping_provider_settings') is null and to_regclass('public.shipping_provider_settings_history') is null, 'checked'"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
