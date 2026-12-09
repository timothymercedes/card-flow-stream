#!/usr/bin/env bash
# Daily Crate repair rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../rewards-repair" "$W"/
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
sqlcheck "the crate step matches the live source hash before rehearsal" "select proname||':'||md5(prosrc) from pg_proc where pronamespace='public'::regnamespace and proname='open_daily_crate'" "$(cat live-hashes.txt)"
AS1="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"aaaaaaaa-0000-4000-8000-000000000001\"}',true); set local role authenticated;"
# The live fault, reproduced: any inventory prize fails and nothing is saved.
$P -c "update public.crate_rewards set is_active=(slug='badge_collector')" >/dev/null
FAULT=$($P -c "begin; $AS1 select * from public.open_daily_crate(); commit;" 2>&1 || true)
case "$FAULT" in *'column reference "reward_slug" is ambiguous'*) echo "PASS sql  live fault reproduced: badge, title, frame and theme prizes fail with an error";; *) echo 'FAIL fault not reproduced'; exit 1;; esac
sqlcheck "the failed opening saved nothing" "select (select count(*) from public.user_crate_state)+(select count(*) from public.user_rewards)+(select count(*) from public.xp_events)" "0"
$P -c "update public.crate_rewards set is_active=true" >/dev/null
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('t','only_prize','xp_of')),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname<>'t_results'"
UNTOUCHED="select md5(coalesce(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text),'')) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('t','only_prize','xp_of','open_daily_crate')"
PRIZES="select md5(string_agg(slug||kind||rarity||coalesce(value,'')||xp_bonus||weight||is_active||created_at, ',' order by slug)) from public.crate_rewards"
BEFORE=$($P -At -c "$FINGER"); U0=$($P -At -c "$UNTOUCHED"); Z0=$($P -At -c "$PRIZES")
ACL0=$($P -At -c "select coalesce(proacl::text,'') from pg_proc where proname='open_daily_crate'")
# What the unchanged rule picks for 300 fixed random seeds, computed independently of the function.
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_expect(seed int primary key, slug text);
DO $$ DECLARE s int; tw bigint; pk bigint; r record; BEGIN
  SELECT sum(weight) INTO tw FROM public.crate_rewards WHERE is_active;
  FOR s IN 1..300 LOOP
    PERFORM setseed(s/301.0); pk := floor(random()*tw)::bigint;
    FOR r IN SELECT * FROM public.crate_rewards WHERE is_active ORDER BY created_at LOOP
      IF pk < r.weight THEN EXIT; END IF; pk := pk - r.weight; END LOOP;
    INSERT INTO public.t_expect VALUES (s, r.slug);
  END LOOP; END $$;
SQL
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck "every other database step is unchanged" "$UNTOUCHED" "$U0"
sqlcheck "prize list, weights and XP are unchanged" "$PRIZES" "$Z0"
sqlcheck "who may open a crate is unchanged" "select coalesce(proacl::text,'') from pg_proc where proname='open_daily_crate'" "$ACL0"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_got(seed int primary key, slug text);
DO $$ DECLARE s int; g text; BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000006"}',false);
  FOR s IN 1..300 LOOP
    DELETE FROM public.user_crate_state WHERE user_id='aaaaaaaa-0000-4000-8000-000000000006';
    PERFORM setseed(s/301.0); SELECT reward_slug INTO g FROM public.open_daily_crate();
    INSERT INTO public.t_got VALUES (s, g);
  END LOOP; END $$;
SQL
sqlcheck "300 fixed draws pick exactly the prize the unchanged rule picks (same probabilities)" "select count(*) filter (where e.slug=g.slug)||'/'||count(*)||':'||count(distinct g.slug) from public.t_expect e join public.t_got g using(seed)" "300/300:$($P -At -c 'select count(distinct slug) from public.t_expect')"
$P -v ON_ERROR_STOP=1 -c "delete from public.xp_events; delete from public.user_rewards; delete from public.user_crate_state; delete from public.user_progression; drop table public.t_expect, public.t_got"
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
# Eight simultaneous openings by one member: exactly one prize.
$P -v ON_ERROR_STOP=1 -c "update public.crate_rewards set is_active=true; delete from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000006'"
AS6="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"aaaaaaaa-0000-4000-8000-000000000006\"}',true); set local role authenticated;"
for i in 1 2 3 4 5 6 7 8; do $P -c "begin; $AS6 select pg_sleep(0.2); select * from public.open_daily_crate(); commit;" >/dev/null 2>&1 & done; wait
sqlcheck "eight simultaneous openings give one prize, one XP grant and one count" "select (select count(*) from public.xp_events where user_id='aaaaaaaa-0000-4000-8000-000000000006')||':'||(select total_opened from public.user_crate_state where user_id='aaaaaaaa-0000-4000-8000-000000000006')||':'||(select coalesce(sum(quantity),0) <= 1 from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000006')" "1:1:true"
$P -v ON_ERROR_STOP=1 -c "DROP FUNCTION public.t(text,text,text,text,text); DROP FUNCTION public.only_prize(text); DROP FUNCTION public.xp_of(uuid); DROP TABLE public.t_results"
$P -v ON_ERROR_STOP=1 -f rollback.sql
sqlcheck "rehearsal rollback restores the live step exactly" "$FINGER" "$BEFORE"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo 'PASS rehearsal rollback and reapply'
echo 'ALL DAILY CRATE REHEARSAL CHECKS PASSED'
