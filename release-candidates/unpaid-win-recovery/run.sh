#!/usr/bin/env bash
# Unpaid live win recovery: rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/unpaid-win-recovery"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/unpaid-win-recovery/run.sh"; fi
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
# The shared database validates every notice (allowed kinds, length, internal links). The structure copy carries
# triggers for orders only, so the same validation is switched on here; a refused notice kind would otherwise pass unnoticed.
$P -c "DO \$d\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END \$d\$"
# The three functions this package replaces must be, in this copy, exactly what runs on the shared database.
LIVE=$(grep -v '^#' live-hashes.txt | tr '\n' ' ')
check_live() { for pair in $LIVE; do f=${pair%%=*}; h=${pair##*=}; got=$($P -At -c "select md5(pg_get_functiondef(oid)) from pg_proc where proname = '$f' and pronamespace = 'public'::regnamespace"); $P -c "insert into t_results(name, ok, got) values ('$1: $f is exactly what runs on the shared database', '$got' = '$h', '$got')"; done; }
# The structure copy is older than the shared database for record_unpaid_auction_win. rollback.sql holds the
# three functions as they run there today (read Dec 19 2026), so it is loaded first: the rehearsal then starts
# from what really runs, and the same file is proven again as the undo at the end.
$P -f rollback.sql
check_live "before the package"
$P -f schema.sql; $P -f schema.sql
$P -f scenarios.sql >/dev/null
if [ -n "${DEBUG_SQL:-}" ]; then $P -At -c "$DEBUG_SQL"; fi
$P -f rollback.sql
check_live "after switch-off"
$P -c "insert into t_results(name, ok, got) select 'switch-off removes both functions and keeps every record', to_regprocedure('public.expire_unpaid_live_win(uuid,boolean)') is null and to_regprocedure('public.claim_live_win_payment(uuid,uuid)') is null and (select count(*) from orders where cancel_reason = 'unpaid_win_expired') = 3, 'checked'"
$P -f schema.sql
$P -c "select t('switching back on works again', null, \$\$select public.expire_unpaid_live_win('00000000-0000-0000-0000-000000000103', true)->>'why'\$\$, 'window_open')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name || case when ok then '' else '   [got ' || coalesce(got,'null') || ']' end from t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from t_results"
