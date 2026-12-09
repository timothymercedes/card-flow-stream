#!/usr/bin/env bash
# P2-06 rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../member-account-sync" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; A=../member-account-sync
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -f $A/schema.sql
$P -v ON_ERROR_STOP=1 -f setup.sql
$P -v ON_ERROR_STOP=1 -f fixtures.sql
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
LIVE="$(paste -sd, live-hashes.txt)"
sqlcheck "the two existing social steps match the live source hashes before rehearsal" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('social_post_visible','social_post_interactable')" "$LIVE"
NEW_FUNCS="'community_activity_preference','community_listing_public','community_activity_current','publish_community_activity','guard_community_activity_post','touch_community_activity','community_vault_activity','community_show_activity','community_seller_activity','community_achievement_activity','community_achievement_definition_activity','community_merchandise_activity','community_activity_preference_changed','t'"
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ($NEW_FUNCS,'social_post_visible','social_post_interactable')),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || cmd || coalesce(qual,'') || coalesce(with_check,''), ',' order by schemaname, tablename, policyname) from pg_policies),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal and tgname not like 'community\\_%' and tgname<>'posts_guard_community_activity'),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname<>'t_results'"
BEFORE=$($P -At -c "$FINGER")
REGULAR="select id::text||user_id::text||username||caption||coalesce(image_url,'')||visibility||moderation_status from public.posts where id='10000000-0000-4000-8000-000000000001'"
REG0=$($P -At -c "$REGULAR")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "PASS sql  existing tables, grants, policies, unrelated triggers and functions unchanged" || { echo 'FAIL existing structure changed'; exit 1; }
sqlcheck "existing ordinary post is byte-for-byte unchanged" "$REGULAR" "$REG0"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t(_name text,_role text,_uid text,_sql text,_expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims',json_build_object('role',_role,'sub',coalesce(_uid,''))::text,true);
  EXECUTE format('SET LOCAL ROLE %I',_role);
  BEGIN EXECUTE _sql INTO got; got:=coalesce(got,'null'); EXCEPTION WHEN OTHERS THEN got:='ERROR: '||SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name,ok) VALUES(_name||' -> '||left(got,120),got=_expect);
END $f$;
SQL
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end||name from public.t_results order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
echo "PASS $($P -At -c 'select count(*) from public.t_results') exact database assertions"
# Two server-side generation attempts for one source at the same time create exactly one post.
for side in 1 2; do
  $P >"$D/race-$side.out" 2>&1 <<'SQL' &
BEGIN;
SELECT public.publish_community_activity('aaaaaaaa-0000-4000-8000-000000000001','merchandise','50000000-0000-4000-8000-000000000099','Concurrent public merchandise',NULL);
COMMIT;
SQL
  eval "PID$side=$!"
done
wait "$PID1"; wait "$PID2"
sqlcheck "simultaneous retries make exactly one automatic post" "select count(*) from public.posts where activity_kind='merchandise' and activity_source_id='50000000-0000-4000-8000-000000000099'" "1"
# Safe recovery keeps every activity, interaction, source and preference record.
KEEP="select md5(coalesce(string_agg(p.id::text||p.activity_kind||coalesce(p.deleted_at::text,''), ',' order by p.id),'')) from public.posts p"
K0=$($P -At -c "$KEEP")
$P -v ON_ERROR_STOP=1 -c "update public.member_synced_state set payload=jsonb_set(payload,'{communityActivity,enabled}','true'::jsonb) where user_id='aaaaaaaa-0000-4000-8000-000000000001' and kind='activity'"
[ "$($P -At -c "select count(*) from public.posts p where p.activity_kind is not null and p.deleted_at is null and public.social_post_visible(p.id)")" -gt 0 ]
$P -v ON_ERROR_STOP=1 -f recovery.sql
sqlcheck "recovery hides every automatic post from visitors" "select count(*) from public.posts p where p.activity_kind is not null and public.social_post_visible(p.id)" "0"
sqlcheck "recovery keeps ordinary Community posts public" "select count(*) from public.posts p where p.activity_kind is null and public.social_post_visible(p.id)" "2"
sqlcheck "recovery changes no automatic post or deletion marker" "$KEEP" "$K0"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
[ "$($P -At -c "select count(*) from public.posts p where p.activity_kind is not null and p.deleted_at is null and public.social_post_visible(p.id)")" -gt 0 ] && echo 'PASS sql  recovery undo restores current public activity'
if $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>"$D/rb.err"; then echo 'FAIL rollback ran with records present'; exit 1; fi
grep -q 'Community activity records exist: use recovery.sql' "$D/rb.err" && echo 'PASS sql  destructive rehearsal rollback refuses while records exist'
$P -v ON_ERROR_STOP=1 <<'SQL'
DELETE FROM public.post_reactions;
DELETE FROM public.post_comments;
DELETE FROM public.posts WHERE activity_kind IS NOT NULL;
UPDATE public.member_synced_state SET payload=payload-'communityActivity' WHERE kind='activity';
DROP FUNCTION public.t(text,text,text,text,text);
DROP TABLE public.t_results;
SQL
$P -v ON_ERROR_STOP=1 -f rollback.sql
sqlcheck "empty rehearsal rollback restores every pre-existing structure rule" "$FINGER" "$BEFORE"
sqlcheck "ordinary post survives rollback unchanged" "$REGULAR" "$REG0"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo 'PASS empty rehearsal rollback and reapply'
echo 'ALL COMMUNITY ACTIVITY REHEARSAL CHECKS PASSED'
