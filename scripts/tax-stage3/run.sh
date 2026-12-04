#!/usr/bin/env bash
# Tax Stage 3 storage candidate on a throwaway local Postgres. Never touches a real database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/tax-stage3/run.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/tax-stage3
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null 2>&1
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
q -f scripts/refund-reversal-first/harness-schema.sql
q -c "INSERT INTO public.user_roles VALUES ('00000000-0000-4000-8000-0000000000aa','owner')" \
  -c "CREATE TABLE public.orders(id uuid PRIMARY KEY, tax_cents bigint DEFAULT 0)" \
  -c "INSERT INTO public.orders(id) VALUES ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003')"
BEFORE=$(q -c "select md5(string_agg(c.relname::text||c.relkind::text, ',' order by c.relname)) from pg_class c where c.relnamespace='public'::regnamespace")
q -f $RC/migration.sql
if q -f $RC/migration.sql >/dev/null 2>"$D/again.log"; then echo "FAIL: second apply allowed"; exit 1; else echo "PASS: second apply refused ($(grep -m1 -o 'preflight.*' "$D/again.log"))"; fi
q -f scripts/tax-stage3/scenarios.sql 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //' | grep -v '^$'
echo "== rollback =="
if q -f $RC/rollback.sql >/dev/null 2>"$D/rb.log"; then echo "FAIL: rollback ran over live tax records"; exit 1; else echo "PASS: rollback refuses while live tax records exist ($(grep -m1 -o 'rollback refused.*' "$D/rb.log"))"; fi
q -c "SET session_replication_role=replica; DELETE FROM order_tax_lines WHERE environment='live'; DELETE FROM order_tax_calculations WHERE environment='live'"
if q -f $RC/rollback.sql >/dev/null 2>"$D/rb.log"; then echo "FAIL: rollback ran over seller tax identities"; exit 1; else echo "PASS: rollback refuses while seller tax identities exist ($(grep -m1 -o 'rollback refused.*' "$D/rb.log"))"; fi
q -c "SET session_replication_role=replica; DELETE FROM seller_tax_identities"
q -f $RC/rollback.sql 2>/dev/null; echo "PASS: rollback runs once tax records are exported/cleared"
q -f $RC/rollback.sql 2>/dev/null; echo "PASS: rollback is repeatable"
AFTER=$(q -c "select md5(string_agg(c.relname::text||c.relkind::text, ',' order by c.relname)) from pg_class c where c.relnamespace='public'::regnamespace")
[ "$BEFORE" = "$AFTER" ] && echo "PASS: after rollback the database objects are exactly as before" || { echo "FAIL: objects differ after rollback"; exit 1; }
q -f $RC/migration.sql; echo "PASS: applies again after rollback"
