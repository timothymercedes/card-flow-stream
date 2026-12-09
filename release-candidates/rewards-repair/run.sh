#!/usr/bin/env bash
# P2-18 rewards repair rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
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
$P -v ON_ERROR_STOP=1 -f setup.sql
$P -v ON_ERROR_STOP=1 -f fixtures.sql
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
LIVE="$(paste -sd, live-hashes.txt)"
sqlcheck "the eight existing reward steps match the live source hashes before rehearsal" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('award_bid_progress','award_xp','bump_quest_progress','check_combo_achievements','check_shipping_achievements','claim_daily_login','unlock_achievement','xp_to_level')" "$LIVE"
# The three live faults, reproduced before the repair.
fault() { $P -At -c "do \$\$ begin $2; raise notice 'NOFAULT'; exception when others then raise notice 'FAULT %', sqlerrm; end \$\$" 2>&1 | grep -q "FAULT .*$3" && echo "PASS sql  live fault reproduced: $1" || { echo "FAIL fault not reproduced: $1"; exit 1; }; }
fault "every package scan is refused" "insert into public.shipping_scans(scanned_by,code,kind,result) values ('aaaaaaaa-0000-4000-8000-000000000001','PRE','package','unmatched')" "scan_type"
fault "every bidding streak save is refused" "insert into public.user_combo_streaks(user_id,stream_id,combo_count,best_combo,last_bid_at) values ('bbbbbbbb-0000-4000-8000-000000000002','11111111-0000-4000-8000-000000000001',1,1,now())" "current_streak"
fault "no achievement can be earned" "perform public.unlock_achievement('bbbbbbbb-0000-4000-8000-000000000002','first_bid')" "award_xp"
sqlcheck "the faults left no records behind" "select (select count(*) from public.shipping_scans)+(select count(*) from public.user_combo_streaks)+(select count(*) from public.user_achievements)" "0"
NEW_FUNCS="'reward_grant_xp','reward_bump_quest','reward_activity','t','has_ach','xp_of','quest_of'"
CHANGED="'award_bid_progress','check_combo_achievements','check_shipping_achievements','claim_daily_login','unlock_achievement'"
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ($NEW_FUNCS)),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || cmd || coalesce(qual,'') || coalesce(with_check,''), ',' order by schemaname, tablename, policyname) from pg_policies),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname<>'t_results'"
UNTOUCHED="select md5(coalesce(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text),'')) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ($NEW_FUNCS,$CHANGED)"
BEFORE=$($P -At -c "$FINGER"); U0=$($P -At -c "$UNTOUCHED")
RULES="select md5((select string_agg(slug||xp_reward||target||kind, ',' order by slug) from public.daily_quests)||(select string_agg(slug||xp_reward||coalesce(threshold::text,''), ',' order by slug) from public.achievements))"
R0=$($P -At -c "$RULES")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck "every other database step, including award_xp, bump_quest_progress and the level rule, is unchanged" "$UNTOUCHED" "$U0"
sqlcheck "no quest reward, target or achievement amount changed" "$RULES" "$R0"
sqlcheck "nothing was granted for past activity" "select (select count(*) from public.xp_events)+(select count(*) from public.user_achievements)+(select count(*) from public.user_quest_progress)" "0"
sqlcheck "the corrected steps keep their owner-only permissions" "select string_agg(proname||has_function_privilege('authenticated',oid,'execute')::text||has_function_privilege('anon',oid,'execute')::text, ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('unlock_achievement','reward_grant_xp','reward_bump_quest','reward_activity')" "reward_activityfalsefalse,reward_bump_questfalsefalse,reward_grant_xpfalsefalse,unlock_achievementfalsefalse"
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
# Simultaneous logins and simultaneous payment replays grant once.
$P -v ON_ERROR_STOP=1 -c "insert into auth.users(id,email) values ('eeeeeeee-0000-4000-8000-000000000005','race@rewards.test'); insert into public.profiles(id,username,is_seller,seller_status,is_demo) values ('eeeeeeee-0000-4000-8000-000000000005','rewardrace',false,'none',false); insert into public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip) values ('22222222-0000-4000-8000-000000000009','eeeeeeee-0000-4000-8000-000000000005','aaaaaaaa-0000-4000-8000-000000000001','Race',5,'E','1 St','City','00000')"
for side in 1 2 3 4; do
  $P -c "begin; select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"eeeeeeee-0000-4000-8000-000000000005\"}',true); set local role authenticated; select * from public.claim_daily_login(); commit;" >/dev/null 2>&1 &
  $P -c "update public.orders set paid_at=now() where id='22222222-0000-4000-8000-000000000009' and paid_at is null" >/dev/null 2>&1 &
done
wait
sqlcheck "four simultaneous logins give one login reward and one quest reward" "select string_agg(reason||':'||n, ',' order by reason) from (select reason, count(*) n from public.xp_events where user_id='eeeeeeee-0000-4000-8000-000000000005' group by reason) x" "daily_login:1,quest:daily_login:1,quest:weekly_purchase:1"
sqlcheck "lifetime XP still equals the XP history after the race" "select count(*) from public.user_progression p where p.lifetime_xp <> coalesce((select sum(amount) from public.xp_events e where e.user_id=p.user_id),0)" "0"
# Safe switch-off keeps every record and keeps scans working.
KEEP="select md5((select coalesce(string_agg(id::text||amount, ',' order by id),'') from public.xp_events)||(select coalesce(string_agg(id::text, ',' order by id),'') from public.user_achievements)||(select coalesce(string_agg(id::text||progress, ',' order by id),'') from public.user_quest_progress))"
K0=$($P -At -c "$KEEP")
$P -v ON_ERROR_STOP=1 -f recovery.sql
$P -v ON_ERROR_STOP=1 -c "insert into public.follows(follower_id,followee_id) values ('eeeeeeee-0000-4000-8000-000000000005','aaaaaaaa-0000-4000-8000-000000000001'); insert into public.shipping_scans(scanned_by,code,kind,result) values ('aaaaaaaa-0000-4000-8000-000000000001','R1','package','unmatched')"
sqlcheck "switch-off stops new automatic rewards and deletes nothing" "$KEEP" "$K0"
sqlcheck "package scans still save while switched off" "select count(*) from public.shipping_scans where code='R1'" "1"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -v ON_ERROR_STOP=1 -c "insert into public.stories(user_id,username,image_url) values ('eeeeeeee-0000-4000-8000-000000000005','rewardrace','https://example.test/c.jpg')"
sqlcheck "switching back on resumes rewards" "select public.has_ach('eeeeeeee-0000-4000-8000-000000000005','first_story')" "1"
$P -v ON_ERROR_STOP=1 <<'SQL'
DROP FUNCTION public.t(text,text,text,text,text); DROP FUNCTION public.has_ach(uuid,text); DROP FUNCTION public.xp_of(uuid); DROP FUNCTION public.quest_of(uuid,text);
DROP TABLE public.t_results;
SQL
$P -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
sqlcheck "rehearsal rollback restores every pre-existing structure rule and the live steps exactly" "$FINGER" "$BEFORE"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo 'PASS rehearsal rollback and reapply'
echo 'ALL REWARDS REPAIR REHEARSAL CHECKS PASSED'
