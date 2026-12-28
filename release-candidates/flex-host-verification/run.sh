#!/usr/bin/env bash
# Isolated rehearsal on a throwaway local database. Never touches the shared database.
set -euo pipefail
PG_BIN="$(dirname "$(readlink -f "$(command -v initdb)")")"; export PATH="$PG_BIN:$PATH"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp -R "$HERE"/. "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -f "$HERE/setup.sql" -f "$HERE/rollback.sql" >/dev/null
"${P[@]}" -c "CREATE TRIGGER a0_live_streams_require_approved_seller BEFORE INSERT OR UPDATE ON public.live_streams FOR EACH ROW EXECUTE FUNCTION live_streams_require_approved_seller()" >/dev/null
H="SELECT md5(prosrc) FROM pg_proc WHERE proname='live_streams_require_approved_seller'"
[ "$("${P[@]}" -Atc "$H")" = "$(cat "$HERE/live-hash.txt")" ] || { echo 'baseline differs from live'; exit 3; }
# Before: the gap exists.
"${P[@]}" -c "SELECT set_config('test.uid','00000000-0000-4000-8000-000000000001',false); INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000001','show_off','show_off'); DELETE FROM live_streams" >/dev/null
echo 'baseline: an unverified member CAN start a Flex (the reported gap)'
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
"${P[@]}" -f "$HERE/test.sql" 2>&1 | sed -n 's/.*NOTICE:  //p'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
[ "$("${P[@]}" -Atc "$H")" = "$(cat "$HERE/live-hash.txt")" ] && echo 'PASS rollback restores the live function'
