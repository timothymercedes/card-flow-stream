#!/usr/bin/env bash
# Seller-owed postage collection: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database, with the live order rules switched on. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/seller-postage-collection"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/seller-postage-collection/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
one(){ $P -At -c "$1"; }
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f setup.sql >/dev/null
FN="select md5(string_agg(p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.proname not like 'seller_postage%' and p.proname not in ('dispute_seller_postage', 'decide_seller_postage', 'set_seller_postage_settings')"
PRE=$(one "$FN")
$P -f schema.sql; $P -f schema.sql
$P -c "insert into t_results(name, ok, got) values ('installing it (twice) replaces no existing step', '$PRE' = ($FN), 'compared')"
$P -c "insert into t_results(name, ok, got) select 'the live order rules are switched on during the rehearsal', count(*) filter (where tgenabled = 'O') >= 10 and count(*) filter (where tgname = 'trg_orders_guard_payout_fields' and tgenabled = 'O') = 1, count(*)::text from pg_trigger where tgrelid = 'public.orders'::regclass and not tgisinternal"
$P -f scenarios.sql >/dev/null
# Four collections for the same seller at the same moment keep the amount once.
one "select mk(520, '00000000-0000-0000-0000-0000000000a1', 700, '0 seconds', true)" >/dev/null
one "select seller_postage_charge(oid(520), 'production', 'free_shipping', 136, 0, 0, 136, 'easypost:shp_race', 'Free shipping offered by the seller.')" >/dev/null
for i in 1 2 3 4; do one "select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'race$i')" >/dev/null 2>&1 & done; wait
$P -c "insert into t_results(name, ok, got) select 'four collections at the same moment keep the amount once', applied_cents = 136 and (select count(*) || ':' || coalesce(sum(amount_cents), 0) from payout_ledger_events where reason = 'seller_postage_kept' and details->>'charge_id' = c.id::text) = '1:136', applied_cents::text || '/' || (select count(*) || ':' || coalesce(sum(amount_cents), 0) from payout_ledger_events where reason = 'seller_postage_kept' and details->>'charge_id' = c.id::text) from seller_postage_charges c where reference = 'easypost:shp_race'"
$P -c "insert into t_results(name, ok, got) select 'an amount left over from a held order is kept from the next earnings, once', applied_cents = 78 and (select count(*) from seller_postage_applications a where a.charge_id = c.id and a.order_id = oid(520)) = 1, applied_cents::text from seller_postage_charges c where reference = 'easypost:shp_g'"
$P -c "insert into t_results(name, ok, got) select 'that order holds exactly the two amounts', coalesce(payout_paid_amount_cents, 0) = 214, coalesce(payout_paid_amount_cents, 0)::text from orders where id = oid(520)"
# The same charge recorded four times at the same moment exists once.
one "select mk(521, '00000000-0000-0000-0000-0000000000a1', 700, '0 seconds', true)" >/dev/null
for i in 1 2 3 4; do one "select seller_postage_charge(oid(521), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_same', 'Free shipping offered by the seller.')" >/dev/null 2>&1 & done; wait
$P -c "insert into t_results(name, ok, got) select 'the same postage recorded four times at once is one charge', count(*) = 1, count(*)::text from seller_postage_charges where reference = 'easypost:shp_same'"
FP="select (select count(*) || ':' || sum(original_cents) || ':' || sum(amount_cents) || ':' || sum(applied_cents) from seller_postage_charges) || '/' || (select count(*) || ':' || sum(amount_cents) from seller_postage_events) || '/' || (select count(*) || ':' || sum(cents) from seller_postage_applications) || '/' || (select count(*) from seller_postage_settings_history)"
if $Q -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when charges are recorded', false, 'it ran')"; else $P -c "insert into t_results(name, ok, got) values ('rollback.sql refuses when charges are recorded', true, 'refused')"; fi
BEFORE=$(one "$FP"); $P -f recovery.sql
$P -c "select t('after switch-off a new charge is refused', null, \$\$select seller_postage_charge(oid(521), 'production', 'free_shipping', 78, 0, 0, 78, 'easypost:shp_after', 'Free shipping offered by the seller.')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select t('after switch-off nothing more is kept', null, \$\$select seller_postage_collect('00000000-0000-0000-0000-0000000000a1', 'after')::text\$\$, 'ERROR: permission denied%')" >/dev/null
$P -c "select t('after switch-off a seller still reads their own charges', '00000000-0000-0000-0000-0000000000a1', \$\$select (count(*) > 0)::text from seller_postage_charges\$\$, 'true')" >/dev/null
$P -c "select t('after switch-off a review can still give money back', null, \$\$select decide_seller_postage('00000000-0000-0000-0000-0000000000c1', (select id from seller_postage_charges where reference = 'easypost:shp_race'), 0, 'Returned after switch-off.') ->> 'returned_cents'\$\$, '136')" >/dev/null
$P -c "insert into t_results(name, ok, got) select 'switch-off keeps every charge line', (select count(*) from seller_postage_charges) = split_part(split_part('$BEFORE', '/', 1), ':', 1)::int, 'checked'"
$P -f recovery-undo.sql
$P -c "select t('switching back on lets the Owner turn collection on again', null, \$\$select coalesce(set_seller_postage_settings('00000000-0000-0000-0000-0000000000c1', true, 72, 'Back on')::text, 'done')\$\$, '%')" >/dev/null
$P -c "select t('the existing balance and other orders are unchanged at the end', 'postgres', \$\$select (t_fp() = (select v from t_keep where k = 'untouched_before'))::text\$\$, 'true')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
exit 0
