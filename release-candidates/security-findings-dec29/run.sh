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
"${P[@]}" -f "$HERE/setup.sql" >/dev/null
HASHES="SELECT proname || ' ' || md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('account_investigations_before','check_username_change_eligibility','chat_messages_validate','claim_daily_login') ORDER BY proname"
RULES="SELECT md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual,'') || coalesce(with_check,''), '|' ORDER BY tablename, policyname)) FROM pg_policies WHERE schemaname='public'"
same_as_live() { "${P[@]}" -Atc "$HASHES" | diff -u "$HERE/live-hashes.txt" - >/dev/null || { echo "$1: functions differ from live"; exit 3; }; }
checks() { PGOPTIONS="-c test.phase=$1" "${P[@]}" -f "$HERE/test.sql" > "$D/out.$1" 2>&1 || { grep -E 'FAIL|ERROR' "$D/out.$1" >&2; exit 4; }; grep -c 'NOTICE:  ok ' "$D/out.$1"; }
race() { # two simultaneous daily claims by the same member; prints how many rewards were paid
  "${P[@]}" -c "TRUNCATE xp_events; DELETE FROM user_progression" >/dev/null
  U="SET ROLE authenticated; SELECT set_config('test.uid','00000000-0000-4000-8000-000000000001',false);"
  "${P[@]}" -c "$U" -c "BEGIN; SELECT * FROM claim_daily_login(); SELECT pg_sleep(1.5); COMMIT" >/dev/null & sleep 0.5
  "${P[@]}" -c "$U" -c "SELECT * FROM claim_daily_login()" >/dev/null; wait
  "${P[@]}" -Atc "SELECT count(*) FROM xp_events"
  "${P[@]}" -c "TRUNCATE xp_events; DELETE FROM user_progression" >/dev/null
}
same_as_live baseline; BASE_RULES=$("${P[@]}" -Atc "$RULES")
N=$(checks before)
echo "baseline: $N checks confirm today's behaviour, including each reported gap; simultaneous daily claims paid $(race) rewards"
"${P[@]}" -f "$HERE/apply.sql" >/dev/null
A=$(checks after); sed -n 's/.*NOTICE:  //p' "$D/out.after"; echo "after: $A checks pass"
R=$(race); [ "$R" = 1 ] || { echo "FAIL simultaneous daily claims paid $R rewards"; exit 5; }
echo 'ok simultaneous daily claims pay one reward'
"${P[@]}" -f "$HERE/rollback.sql" >/dev/null
same_as_live rollback; [ "$("${P[@]}" -Atc "$RULES")" = "$BASE_RULES" ] || { echo 'rollback: access rules differ'; exit 6; }
N2=$(checks before); [ "$N2" = "$N" ] || { echo 'rollback: behaviour differs'; exit 7; }
echo "PASS rollback restores the live functions, access rules and behaviour ($N2 checks)"
