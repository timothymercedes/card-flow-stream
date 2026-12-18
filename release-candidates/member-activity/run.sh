#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database.
set -euo pipefail
export PATH=/nix/store/3480mhyhc4fzfja456k38yj2z9hg42ix-postgresql-18.7/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
EXTRA=0; ok() { EXTRA=$((EXTRA+1)); echo "ok  $1"; }; die() { echo "FAILED: $1"; exit 1; }
hashes() { $P -Atc "SELECT proname || ' ' || md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('touch_presence','dm_presence') ORDER BY proname DESC"; }
$P -f "$HERE/setup.sql"; $P -f "$HERE/original.sql"
[ "$(hashes)" = "$(cat "$HERE/live-hashes.txt")" ] || die "the rehearsal's copies differ from the live steps"; ok "the two replaced steps equal the live database's (hashes)"
$P -f "$HERE/apply.sql"
$P -f "$HERE/scenarios.sql"
# Live-update channel rule, as the browser role.
as() { $P -Atc "SET test.uid='$1'; SET test.topic='$2'; SET ROLE authenticated; SELECT count(*) > 0 FROM realtime.messages"; }
M=00000000-0000-4000-8000-00000000000
T1=$($P -Atc "SELECT t.topic(1)"); T2=$($P -Atc "SELECT t.topic(2)")
[ "$(as ${M}3 "$T1")" = t ] || die "permitted viewer refused on the channel"; ok "a permitted viewer may listen to the member's channel"
[ "$(as ${M}5 "$T1")" = f ] || die "blocked member allowed on the channel"; ok "a blocked member may not listen"
[ "$(as ${M}3 "$T2")" = f ] || die "non-mutual allowed on the channel"; ok "someone who is not a mutual follower may not listen"
[ "$(as ${M}3 "activity:guess")" = f ] || die "guessed channel allowed"; ok "a guessed channel name is refused"
[ "$(as ${M}3 "orders")" = f ] || die "other channel opened"; ok "the rule opens no other channel"
[ "$($P -Atc "SET test.uid='${M}3'; SET ROLE authenticated; SELECT count(*) FROM public.member_activity(ARRAY['${M}1'::uuid])")" = 1 ] || die "member read as browser role"; ok "the member read works as the browser role"
# A fault in the live-update service must never block a block, an unfollow, a show or a page.
$P -c "ALTER FUNCTION realtime.send(jsonb, text, text, boolean) RENAME TO send_off"
$P >/dev/null <<'SQL'
SELECT t.be(3); SELECT touch_presence(); SELECT t.age(3, interval '2 minutes'); SELECT touch_presence();
INSERT INTO user_blocks(blocker_id, blocked_id) VALUES (t.m(3), t.m(7));
INSERT INTO follows VALUES (t.m(7), t.m(3)); DELETE FROM follows WHERE follower_id = t.m(7);
UPDATE personal_social_identities SET audience = 'only_me' WHERE user_id = t.m(7); INSERT INTO account_deactivations VALUES (t.m(5));
INSERT INTO live_streams(seller_id, status) VALUES (t.m(3), 'live'); UPDATE live_streams SET status = 'ended' WHERE seller_id = t.m(3);
SELECT t.be(3); SELECT set_activity_visibility('followers'); SELECT activity_sign_out();
SQL
ok "with the live-update service failing, beats, blocks, unfollows, shows and settings still succeed"
$P -c "ALTER FUNCTION realtime.send_off(jsonb, text, text, boolean) RENAME TO send"
# Switch-off keeps every row and restores the earlier steps exactly.
ROWS="SELECT (SELECT count(*) FROM member_activity_settings) || ':' || (SELECT count(*) FROM member_activity_sessions) || ':' || (SELECT md5(string_agg(user_id::text || show_presence::text, ',' ORDER BY user_id)) FROM user_messaging_prefs)"
B=$($P -Atc "$ROWS"); $P -f "$HERE/recovery.sql"; A=$($P -Atc "$ROWS")
[ "$A" = "$B" ] || die "switch-off changed records"; ok "switch-off keeps every record"
[ "$(hashes)" = "$(cat "$HERE/live-hashes.txt")" ] || die "switch-off did not restore the earlier steps"; ok "switch-off restores the two earlier steps exactly"
[ "$($P -Atc "SELECT has_function_privilege('authenticated','member_activity(uuid[])','execute') OR has_function_privilege('anon','member_live_now(uuid[])','execute') OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname LIKE 'zz_member_%') OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='realtime')")" = f ] || die "switch-off left an entry point"; ok "switch-off closes every new entry point, trigger and channel rule"
$P -c "SELECT t.be(1); SELECT touch_presence(); INSERT INTO user_blocks(blocker_id, blocked_id) VALUES (t.m(2), t.m(7)); UPDATE live_streams SET status='live' WHERE seller_id = t.m(1);" >/dev/null; ok "after switch-off the earlier beat, blocks and shows work"
N=$($P -Atc "SELECT count(*) FROM t.passed")
echo "ALL PASS: $((N + EXTRA)) checks"
