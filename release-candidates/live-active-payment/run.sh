#!/usr/bin/env bash
# Unpaid live win recovery: rehearsal on a throwaway local Postgres built from the
# structure-only copy of the live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/live-active-payment"; cp -r "$HERE/../unpaid-win-recovery" "$W/"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/live-active-payment/run.sh"; fi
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
$P -f ../unpaid-win-recovery/schema.sql
$P -f baseline.sql
$P -c "insert into t_results(name,ok,got) values ('expiry baseline matches live Dec 25',md5(pg_get_functiondef('public.expire_unpaid_live_win(uuid,boolean)'::regprocedure)) = '308e6039e139752937b1646290caad90', 'hash checked')"
$P -f schema.sql; $P -f schema.sql
$P -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || ' ' || name || ' [' || coalesce(got,'') || ']' from t_results order by n"
$P -At -c "select case when count(*) filter(where not ok)=0 then 'ALL ' || count(*) || ' CHECKS PASSED' else 'FAILED' end from t_results"
$P -At -c "select count(*) filter(where not ok)=0 from t_results" | grep -qx t
