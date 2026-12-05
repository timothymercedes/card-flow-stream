#!/usr/bin/env bash
# Rehearses the order-address rules on a throwaway local Postgres built from a structure-only snapshot of the
# live database (every table's columns and unique rules, every database function, and the exact constraints,
# 31 triggers and 7 row rules of orders). No live rows are copied and the shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = "0" ]; then # Postgres refuses to run as root: re-run from a copy an unprivileged user owns.
  W=$(mktemp -d); cp -r "$HERE"/. "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/run.sh"
fi
cd "$HERE"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -v ON_ERROR_STOP=1 -f harness-pre.sql
gunzip -c snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c snapshot-functions.sql.gz > "$D/functions.sql"
# Tables and functions depend on each other (defaults, return types), so load them in two passes.
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f harness-post.sql
echo "copy: $($P -At -c "select (select count(*) from pg_tables where schemaname='public')||' tables, '||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||' functions, '||(select count(*) from pg_trigger where tgrelid='public.orders'::regclass and not tgisinternal)||' order triggers, '||(select count(*) from pg_policies where tablename='orders')||' order row rules, '||(select count(*) from pg_attribute where attrelid='public.orders'::regclass and attnum>0 and not attisdropped)||' order columns'")"
$P -v ON_ERROR_STOP=1 -f seed.sql
$M -f scenarios-before.sql
$P -v ON_ERROR_STOP=1 -f apply-1-address-function.sql
$P -v ON_ERROR_STOP=1 -f apply-1-address-function.sql
$M -f scenarios-step1.sql
$P -v ON_ERROR_STOP=1 -f apply-2-column-lock.sql
$P -v ON_ERROR_STOP=1 -f apply-2-column-lock.sql
$M -f scenarios-step2.sql
$P -v ON_ERROR_STOP=1 -f rollback.sql
$M -f scenarios-rollback.sql
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
