#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/candidate"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups bash "$W/candidate/run.sh"; fi
PGBIN=$(ls -d /nix/store/*-postgresql-1*/bin | head -1); export PATH="$PGBIN:$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f "$HERE/setup.sql"
"${P[@]}" -f "$HERE/notification-validation.sql"
"${P[@]}" -c 'CREATE TRIGGER validate_notification BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert()'
"${P[@]}" -f "$HERE/schema.sql"
"${P[@]}" -f "$HERE/scenarios.sql" >/dev/null
"${P[@]}" -f "$HERE/recovery.sql"
"${P[@]}" -c "INSERT INTO checks SELECT 'Recovery keeps every show record',(SELECT md5(string_agg(row_to_json(s)::text,',' ORDER BY id)) FROM live_streams s)=(SELECT fingerprint FROM before_recovery); INSERT INTO checks SELECT 'Recovery closes entry point',NOT has_function_privilege('authenticated','start_profile_ko(uuid,uuid[],text)','execute');"
"${P[@]}" -At -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||name FROM checks; SELECT count(*)||' checks, '||count(*) FILTER(WHERE NOT ok)||' failed' FROM checks; SELECT 1 / CASE WHEN count(*) FILTER(WHERE NOT ok)=0 THEN 1 ELSE 0 END FROM checks"
