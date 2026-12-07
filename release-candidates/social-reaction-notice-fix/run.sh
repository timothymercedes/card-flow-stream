#!/usr/bin/env bash
# Rehearses the reaction alert fix on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
if [ "$(id -u)" = 0 ]; then exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$0"; fi
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; S="$HERE/../../scripts/social-interactions"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -At -v ON_ERROR_STOP=1"
$P -f "$S/harness.sql"; $P -f "$S/setup.sql"
# The live bell refuses alert types it does not know. The older rehearsal lacked this rule, which hid the fault.
$P -c "CREATE FUNCTION notifications_validate_insert() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN
  IF NOT (NEW.type = ANY(ARRAY['like','comment','mention','reply','system'])) THEN RAISE EXCEPTION 'Notification type % is not allowed', NEW.type; END IF;
  IF NEW.link IS NOT NULL AND length(NEW.link) > 200 THEN RAISE EXCEPTION 'Notification link too long'; END IF; RETURN NEW; END \$f\$;
  CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert();"
$P -f "$HERE/scenarios.sql"
Q="social_apply_action"; PO="'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'"; A="'11111111-1111-4111-8111-111111111111'"; R="'22222222-2222-4222-8222-222222222222'"; POQ="'$PO'"; AQ="'$A'"; RQ="'$R'"
checks() { # $1 = label prefix
for src in feed community personal; do
$P <<SQL
SELECT set_config('t.f', fails(\$\$SELECT $Q('$src',$PO,$R,'react','post',$PO,'fire')\$\$)::text, false);
SELECT t('$1 $src: reader reaction on a post is saved', current_setting('t.f')='false' AND EXISTS(SELECT 1 FROM social_content_reactions WHERE source='$src' AND user_id=$R AND reaction='fire'));
SELECT t('$1 $src: author gets one reaction alert of an accepted type', (SELECT count(*) FROM notifications WHERE type='like' AND user_id=$A AND link LIKE '%'||CASE '$src' WHEN 'feed' THEN '/feed' WHEN 'community' THEN '/communities' ELSE '/@author' END||'%')=1);
SELECT set_config('t.f', fails(\$\$SELECT $Q('$src',$PO,$R,'react','post',$PO,'fire')\$\$)::text, false);
SELECT t('$1 $src: same reaction again adds no second alert', current_setting('t.f')='false' AND (SELECT count(*) FROM notifications WHERE type='like' AND link LIKE '%'||CASE '$src' WHEN 'feed' THEN '/feed' WHEN 'community' THEN '/communities' ELSE '/@author' END||'%')=1);
SELECT set_config('t.f', fails(\$\$SELECT $Q('$src',$PO,$R,'react','post',$PO,'love')\$\$)::text, false);
SELECT t('$1 $src: changing the reaction is saved', current_setting('t.f')='false' AND (SELECT reaction FROM social_content_reactions WHERE source='$src' AND user_id=$R AND target_kind='post')='love');
SELECT t('$1 $src: author comment is saved', NOT fails(\$\$SELECT $Q('$src',$PO,$A,'comment',_content=>'Root 😀🔥')\$\$));
SELECT t('$1 $src: emoji comment text is kept exactly', EXISTS(SELECT 1 FROM (SELECT content FROM post_comments UNION ALL SELECT body FROM community_comments UNION ALL SELECT content FROM personal_social_comments) c WHERE content='Root 😀🔥'));
DO \$\$ DECLARE root uuid; BEGIN
  EXECUTE format('SELECT id FROM %I WHERE post_id=$POQ AND user_id=$AQ ORDER BY created_at DESC LIMIT 1', CASE '$src' WHEN 'feed' THEN 'post_comments' WHEN 'community' THEN 'community_comments' ELSE 'personal_social_comments' END) INTO root;
  PERFORM t('$1 $src: reader reply is saved', NOT fails(format('SELECT $Q(%L,$POQ,$RQ,%L,_content=>%L,_parent=>%L)','$src','comment','A reply',root)));
  PERFORM set_config('t.f', fails(format('SELECT $Q(%L,$POQ,$RQ,%L,%L,%L,%L)','$src','react','comment',root,'laugh'))::text, false);
  PERFORM t('$1 $src: reader reaction on a comment is saved', current_setting('t.f')='false' AND EXISTS(SELECT 1 FROM social_content_reactions WHERE source='$src' AND target_id=root AND reaction='laugh'));
  PERFORM set_config('t.f', fails(format('SELECT $Q(%L,$POQ,$RQ,%L,%L,%L,NULL)','$src','react','comment',root))::text, false);
  PERFORM t('$1 $src: removing the reaction works', current_setting('t.f')='false' AND NOT EXISTS(SELECT 1 FROM social_content_reactions WHERE source='$src' AND target_id=root));
  PERFORM t('$1 $src: a non-author cannot delete the comment', fails(format('SELECT $Q(%L,$POQ,$RQ,%L,_target=>%L)','$src','delete_comment',root)));
END \$\$;
SELECT t('$1 $src: reply alert uses an accepted type', (SELECT count(*) FROM notifications WHERE type='reply' AND user_id=$A)>=1);
SELECT t('$1 $src: an invalid reaction is still refused', fails(\$\$SELECT $Q('$src',$PO,$R,'react','post',$PO,'clap2')\$\$));
SQL
done; }
reset() { $P -c "TRUNCATE notifications, social_content_reactions; DELETE FROM post_comments; DELETE FROM community_comments; DELETE FROM personal_social_comments;"; }
echo "== BEFORE the fix (failures expected: this reproduces the fault) =="
checks before; $P -Atc "SELECT count(*) FILTER (WHERE NOT ok)||' of '||count(*)||' checks fail before the fix' FROM t_results WHERE name LIKE 'before%'"
BEFORE_FAIL=$($P -Atc "SELECT count(*) FROM t_results WHERE name LIKE 'before%' AND NOT ok")
reset
$P -f "$HERE/schema.sql"
checks after
# An alert that breaks for any other reason must not undo the action either.
$P -c "CREATE OR REPLACE FUNCTION notify_user(_user_id uuid,_type text,_category text,_body text,_link text) RETURNS void LANGUAGE plpgsql AS \$f\$ BEGIN RAISE EXCEPTION 'alert service down'; END \$f\$;"
reset
$P <<SQL
SELECT set_config('t.f', fails(\$\$SELECT $Q('feed',$PO,$R,'react','post',$PO,'money')\$\$)::text, false);
SELECT t('after broken-alerts: reaction still saved', current_setting('t.f')='false' AND EXISTS(SELECT 1 FROM social_content_reactions WHERE user_id=$R AND reaction='money'));
SELECT set_config('t.f', fails(\$\$SELECT $Q('feed',$PO,$R,'comment',_content=>'Still here')\$\$)::text, false);
SELECT t('after broken-alerts: comment still saved', current_setting('t.f')='false' AND EXISTS(SELECT 1 FROM post_comments WHERE content='Still here'));
SELECT t('after broken-alerts: no alert row was written', (SELECT count(*) FROM notifications)=0);
SELECT t('after privileges: members cannot call the function directly', NOT has_function_privilege('authenticated','social_apply_action(text,uuid,uuid,text,text,uuid,text,text,uuid)','EXECUTE') AND NOT has_function_privilege('anon','social_apply_action(text,uuid,uuid,text,text,uuid,text,text,uuid)','EXECUTE'));
SELECT t('after privileges: still runs as definer with a fixed search path', (SELECT prosecdef AND proconfig::text LIKE '%search_path=public%' FROM pg_proc WHERE proname='social_apply_action'));
SQL
# Rollback restores the earlier function text exactly.
H1=$($P -Atc "SELECT md5(prosrc) FROM pg_proc WHERE proname='social_apply_action'")
$P -f "$HERE/rollback.sql"; H2=$($P -Atc "SELECT md5(prosrc) FROM pg_proc WHERE proname='social_apply_action'")
$P -f "$S/setup.sql" >/dev/null 2>&1 || true
$P -c "SELECT t('after rollback: the earlier function is restored and differs from the fix', '$H1' <> '$H2')"
$P -At -F ' ' -c "SELECT CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, n, name FROM t_results WHERE name LIKE 'after%' ORDER BY n"
AFTER_FAIL=$($P -Atc "SELECT count(*) FROM t_results WHERE name LIKE 'after%' AND NOT ok"); TOTAL=$($P -Atc "SELECT count(*) FROM t_results WHERE name LIKE 'after%'")
echo "Before the fix: $BEFORE_FAIL checks failed (fault reproduced). After the fix: $((TOTAL-AFTER_FAIL)) of $TOTAL passed."
[ "$BEFORE_FAIL" -gt 0 ] && [ "$AFTER_FAIL" = 0 ]
