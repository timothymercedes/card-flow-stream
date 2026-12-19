#!/usr/bin/env bash
# Smart Shipping (profiles + shipping ledger): rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/smart-shipping"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/smart-shipping/run.sh"; fi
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
$P -c "revoke all on public.seller_shipping_profiles, public.shipping_ledger from anon, authenticated, service_role; grant select on public.seller_shipping_profiles to authenticated; grant all on public.seller_shipping_profiles to service_role; grant select, insert on public.shipping_ledger to service_role"
$P -f scenarios.sql >/dev/null
if $Q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when records exist', false, 'it ran')"; else $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when records exist', true, 'refused')"; fi
$P -f recovery.sql
$P -f scenarios-recovery.sql >/dev/null
$P -c "insert into t_results(name, ok, got) select 'switch-off keeps every profile and ledger line', (select count(*) from seller_shipping_profiles) = 1 and (select count(*) from shipping_ledger) = 4, (select count(*) from seller_shipping_profiles)::text || '/' || (select count(*) from shipping_ledger)::text"
$P -f recovery-undo.sql
$P -c "select t('switching back on restores the seller''s read', '00000000-0000-0000-0000-0000000000a1', \$\$select count(*)::text from seller_shipping_profiles\$\$, '1')" >/dev/null
$P -c "select t('existing orders are unchanged at the end', null, \$\$select (t_fp() = (select v from t_keep where k = 'orders_before'))::text\$\$, 'true')" >/dev/null
$P -c "truncate public.shipping_ledger" 2>/dev/null || $P -c "alter table public.shipping_ledger disable trigger user; delete from public.shipping_ledger; delete from public.seller_shipping_profiles"
$P -c "delete from public.seller_shipping_profiles"
$P -f rollback.sql
$P -c "insert into t_results(name, ok, got) select 'empty rehearsal rollback removes both tables', to_regclass('public.shipping_ledger') is null and to_regclass('public.seller_shipping_profiles') is null, 'checked'"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
