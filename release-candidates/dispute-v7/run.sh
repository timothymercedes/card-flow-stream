#!/usr/bin/env bash
# Entire test database is disposable. Never uses the managed project connection.
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
out="${V7_TEST_OUTPUT:-/tmp/v7-final-exact}"
[[ "$out" == /tmp/* ]] || { echo 'Evidence directory must be under /tmp'; exit 1; }
mkdir -p "$out/data" "$out/socket"
if [[ "$(id -u)" == 0 ]]; then
  chown -R 1000:1000 "$out"
  run=(setpriv --reuid 1000 --regid 1000 --clear-groups)
else
  run=()
fi
"${run[@]}" initdb -D "$out/data" -E UTF8 --no-locale -U postgres > "$out/init.log" 2>&1
"${run[@]}" pg_ctl -D "$out/data" -l "$out/postgres.log" -o "-k $out/socket -p 55478 -h 127.0.0.1" -w start
trap '"${run[@]}" pg_ctl -D "$out/data" -m fast -w stop > "$out/stop.log" 2>&1' EXIT
export PGHOST="$out/socket" PGPORT=55478 PGUSER=postgres PGDATABASE=postgres PGSSLMODE=disable V7_TEST_OUTPUT="$out"
psql -X -v ON_ERROR_STOP=1 -f "$root/prerequisites.sql" > "$out/prerequisites.log" 2>&1
psql -X -v ON_ERROR_STOP=1 -f "$root/v5_actual.sql" > "$out/v5.log" 2>&1
psql -X -v ON_ERROR_STOP=1 -f "$root/history.sql" > "$out/history.log" 2>&1
python3 "$root/history_check.py" before
psql -X -v ON_ERROR_STOP=1 -f "$root/0066_dispute_v7_upgrade_and_security.sql" > "$out/migration.log" 2>&1
python3 "$root/history_check.py" after
python3 "$root/verify.py" | tee "$out/scenario-summary.log"
psql -X -P pager=off -c "SELECT p.oid::regprocedure AS signature,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_exec,has_function_privilege('anon',p.oid,'EXECUTE') AS anon_exec FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE '%dispute%' OR p.proname IN ('assign_appeal_reviewer','record_appeal_decision','submit_appeal_waiver','complete_reopened_investigation')) ORDER BY p.proname,p.oid::regprocedure::text" > "$out/rpc-overloads.log"
psql -X -P pager=off -c "SELECT tablename,policyname,cmd,roles,qual,with_check FROM pg_policies WHERE schemaname='public' AND (tablename='disputes' OR tablename LIKE 'dispute_%') ORDER BY tablename,policyname" > "$out/remaining-policies.log"
psql -X -P pager=off -c "SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee='authenticated' AND (table_name='disputes' OR table_name LIKE 'dispute_%') ORDER BY table_name,privilege_type; SELECT table_name,column_name,privilege_type FROM information_schema.column_privileges WHERE table_schema='public' AND grantee='authenticated' AND privilege_type IN ('INSERT','UPDATE','REFERENCES') AND (table_name='disputes' OR table_name LIKE 'dispute_%') ORDER BY table_name,column_name;" > "$out/remaining-grants.log"
sha256sum "$root/0066_dispute_v7_upgrade_and_security.sql" "$root/v5_actual.sql" > "$out/checksums.log"
