#!/usr/bin/env bash
# Withdrawal fee policy + Seller Payout & Connect Fee Reserve: full rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database is never contacted and no provider is called.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL PGSERVICEFILE PGPASSFILE || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); mkdir -p "$W/withdrawal-fee-reserve" "$W/security-order-addresses"; cp "$HERE"/*.sql "$HERE"/*.sh "$W/withdrawal-fee-reserve/"; cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/withdrawal-fee-reserve/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c max_connections=60" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=error"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
FP="select md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname, p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^(withdrawal_fee|payout_reserve|payout_fee_reserve|owner_payout_reserve|owner_approve_withdrawal_fee|owner_set_withdrawal_fee)'"
TG="select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal and c.relname !~ '^(withdrawal_fee|payout_fee_reserve)'"
TB="select md5(string_agg(c.relname || ':' || a.attname || ':' || a.atttypid::regtype::text, ',' order by c.relname, a.attnum)) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and c.relname !~ '^(withdrawal_fee|payout_fee_reserve)'"
FB=$($P -At -c "$FP"); TGB=$($P -At -c "$TG"); TBB=$($P -At -c "$TB")
$P -f schema.sql
FA=$($P -At -c "$FP"); TGA=$($P -At -c "$TG"); TBA=$($P -At -c "$TB")
$P -f setup.sql >/dev/null
$P -c "select ck('no existing function was changed by the package', '$FA'::text, '$FB'::text)" >/dev/null
$P -c "select ck('no rule was added to any existing table', '$TGA'::text, '$TGB'::text)" >/dev/null
$P -c "select ck('no existing table or column was changed', '$TBA'::text, '$TBB'::text)" >/dev/null
$P -f scenarios.sql >/dev/null
bash races.sh "$P" "$D"
LINES=$($P -At -c "select count(*) || '/' || (select count(*) from withdrawal_fee_charges) || '/' || (select count(*) from withdrawal_fee_settings_history) from payout_fee_reserve_ledger")
$P -f recovery.sql
$P -c "select ck('switched off: every switch is off again', (select bool_or(standard_fee_on or instant_available or instant_fee_on)::text from withdrawal_fee_settings), 'false')" >/dev/null
$P -c "select ck('switched off: a new withdrawal has no fee', svc(\$\$select withdrawal_fee_quote('live', 10000, 'standard', now() + interval '1 day')->>'fee_cents'\$\$), '0')" >/dev/null
$P -c "select ck('switched off: no new fee can be attached', left(svc(format(\$\$select withdrawal_fee_attach(%L, %L, 'live', 'standard', 'none', 0, 10000)::text\$\$, mk_req('z', 's1', 10000, now() + interval '1 day'), uid('s1'))), 8), 'refused:')" >/dev/null
$P -c "select ck('switched off: a fee already taken is still returned if its payout comes back', settle('h', 'paid', 'po_h')->>'fee' || '/' || (settle('h', 'returned', 'po_h_ret')->>'cents'), 'collected/150')" >/dev/null
$P -c "select ck('switched off: every earlier record is kept', (select (count(*) - 2) || '/' || (select count(*) from withdrawal_fee_charges) || '/' || (select count(*) from withdrawal_fee_settings_history) from payout_fee_reserve_ledger), '$LINES')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
