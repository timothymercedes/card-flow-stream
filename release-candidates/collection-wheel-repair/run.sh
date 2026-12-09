#!/usr/bin/env bash
# Collection Reward Wheel repair rehearsal on a throwaway local Postgres. The shared database is never contacted.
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
sqlcheck "the wheel step matches the live source hash before rehearsal" "select proname||':'||md5(prosrc) from pg_proc where pronamespace='public'::regnamespace and proname='spin_collection_wheel'" "$(cat live-hashes.txt)"
[ "$(diff <(sed 1,3d schema.sql) live-defs.sql | grep -c '^[<>]')" = 2 ] && echo "PASS sql  the fix differs from the live step in exactly one clause" || { echo 'FAIL more than one clause differs'; exit 1; }
M1="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"aaaaaaaa-0000-4000-8000-000000000001\"}',true); set local role authenticated;"
M2="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"aaaaaaaa-0000-4000-8000-000000000002\"}',true); set local role authenticated;"
ALL="update public.collection_wheel_slots s set is_active = o.was from (select id, is_active was from public.t_slots) o where o.id=s.id"
$P -v ON_ERROR_STOP=1 -c "create table public.t_slots as select id, is_active from public.collection_wheel_slots"
$P -c "update public.collection_wheel_slots set is_active = (reward_slug is not null and reward_kind not in ('credits','xp') and id=(select id from public.collection_wheel_slots where is_active and reward_slug is not null and reward_kind not in ('credits','xp') order by created_at,id limit 1))" >/dev/null
FAULT=$($P -c "begin; $M1 select * from public.spin_collection_wheel('set-1','Set 1'); commit;" 2>&1 || true)
case "$FAULT" in *'column reference "reward_slug" is ambiguous'*) echo "PASS sql  live fault reproduced: a spin landing on a collectible prize fails with an error";; *) echo "FAIL fault not reproduced: $FAULT"; exit 1;; esac
sqlcheck "the failed spin granted and recorded nothing" "select (select count(*) from public.collection_wheel_spins)+(select count(*) from public.user_rewards)+(select count(*) from public.xp_events)+(select count(*) from public.credit_wallets)+(select count(*) from public.credit_transactions)" "0"
$P -v ON_ERROR_STOP=1 -c "$ALL"
UNTOUCHED="select md5(coalesce(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text),'')) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname<>'spin_collection_wheel'"
FINGER="select md5(coalesce(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text),'')) from pg_proc p where p.pronamespace='public'::regnamespace"
SLOTS="select md5(string_agg(id::text||label||rarity||reward_kind||coalesce(reward_slug,'')||credits||xp||weight||is_active||created_at, ',' order by id)) from public.collection_wheel_slots"
U0=$($P -At -c "$UNTOUCHED"); F0=$($P -At -c "$FINGER"); S0=$($P -At -c "$SLOTS")
ACL0=$($P -At -c "select coalesce(proacl::text,'') from pg_proc where proname='spin_collection_wheel'")
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_expect(seed int primary key, slot uuid);
DO $$ DECLARE s int; tw bigint; pk bigint; r record; BEGIN
  SELECT sum(weight) INTO tw FROM public.collection_wheel_slots WHERE is_active AND weight > 0;
  FOR s IN 1..300 LOOP
    PERFORM setseed(s/301.0); pk := floor(random()*tw)::bigint;
    FOR r IN SELECT * FROM public.collection_wheel_slots WHERE is_active AND weight > 0 ORDER BY created_at LOOP
      IF pk < r.weight THEN EXIT; END IF; pk := pk - r.weight; END LOOP;
    INSERT INTO public.t_expect VALUES (s, r.id);
  END LOOP; END $$;
SQL
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
sqlcheck "every other database step is unchanged" "$UNTOUCHED" "$U0"
sqlcheck "wheel slots, weights, credits and XP are unchanged" "$SLOTS" "$S0"
sqlcheck "who may spin is unchanged" "select coalesce(proacl::text,'') from pg_proc where proname='spin_collection_wheel'" "$ACL0"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_got(seed int primary key, slot uuid, already boolean);
DO $$ DECLARE s int; g uuid; a boolean; BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000001"}',false);
  FOR s IN 1..300 LOOP
    PERFORM setseed(s/301.0); SELECT slot_id, already_spun INTO g, a FROM public.spin_collection_wheel('set-'||s, 'Set '||s);
    INSERT INTO public.t_got VALUES (s, g, a);
  END LOOP; END $$;
SQL
sqlcheck "300 fixed spins land exactly where the unchanged rule lands (same chances), all kinds included" "select count(*) filter (where e.slot=g.slot and not g.already)||'/'||count(*)||':'||(count(distinct g.slot)=(select count(distinct slot) from public.t_expect)) from public.t_expect e join public.t_got g using(seed)" "300/300:true"
sqlcheck "collectible prizes from those spins are in the collection" "select (select coalesce(sum(quantity),0) from public.user_rewards where user_id='aaaaaaaa-0000-4000-8000-000000000001') = (select count(*) from public.collection_wheel_spins where user_id='aaaaaaaa-0000-4000-8000-000000000001' and reward_slug is not null and reward_kind not in ('credits','xp')) and (select count(*) from public.user_rewards)>0" "t"
sqlcheck "credits granted equal the credits of the slots landed on, and match the wallet" "select (select balance from public.credit_wallets where user_id='aaaaaaaa-0000-4000-8000-000000000001') = (select sum(credits) from public.collection_wheel_spins where user_id='aaaaaaaa-0000-4000-8000-000000000001')" "t"
sqlcheck "XP granted equals the XP of the slots landed on" "select (select coalesce(sum(amount),0) from public.xp_events where user_id='aaaaaaaa-0000-4000-8000-000000000001' and reason='wheel_spin') = (select sum(xp) from public.collection_wheel_spins where user_id='aaaaaaaa-0000-4000-8000-000000000001')" "t"
B0=$($P -At -c "select balance||':'||(select count(*) from public.collection_wheel_spins)||':'||(select sum(quantity) from public.user_rewards)||':'||(select count(*) from public.xp_events) from public.credit_wallets where user_id='aaaaaaaa-0000-4000-8000-000000000001'")
SEVEN=$($P -At -c "select slot from public.t_got where seed=7")
AGAIN=$($P -At -c "begin; $M1 select already_spun||':'||(slot_id='$SEVEN') from public.spin_collection_wheel('set-7','Set 7'); commit;" | tail -1)
[ "$AGAIN" = "true:true" ] && echo "PASS sql  spinning the same completed set again shows the first result" || { echo "FAIL repeat spin -> $AGAIN"; exit 1; }
sqlcheck "the repeat granted nothing" "select balance||':'||(select count(*) from public.collection_wheel_spins)||':'||(select sum(quantity) from public.user_rewards)||':'||(select count(*) from public.xp_events) from public.credit_wallets where user_id='aaaaaaaa-0000-4000-8000-000000000001'" "$B0"
NOTYET=$($P -c "begin; $M2 select * from public.spin_collection_wheel('open-set','Open'); commit;" 2>&1 || true)
case "$NOTYET" in *'This set is not complete yet'*) echo "PASS sql  a set that is not complete cannot spin";; *) echo "FAIL incomplete set -> $NOTYET"; exit 1;; esac
VIS=$($P -c "begin; select set_config('request.jwt.claims','{\"role\":\"anon\"}',true); set local role anon; select * from public.spin_collection_wheel('set-1','x'); commit;" 2>&1 || true)
case "$VIS" in *'permission denied for function spin_collection_wheel'*) echo "PASS sql  a visitor cannot spin";; *) echo "FAIL visitor -> $VIS"; exit 1;; esac
for i in 1 2 3 4 5 6; do $P -c "begin; $M2 select pg_sleep(0.2); select * from public.spin_collection_wheel('race-set','Race'); commit;" >/dev/null 2>&1 & done; wait
sqlcheck "six simultaneous spins of one set give exactly one spin and one grant" "select (select count(*) from public.collection_wheel_spins where user_id='aaaaaaaa-0000-4000-8000-000000000002')||':'||(select coalesce(sum(amount),0) from public.credit_transactions where user_id='aaaaaaaa-0000-4000-8000-000000000002') = '1:'||(select credits from public.collection_wheel_spins where user_id='aaaaaaaa-0000-4000-8000-000000000002')" "t"
$P -v ON_ERROR_STOP=1 -c "drop table public.t_expect, public.t_got, public.t_slots"
$P -v ON_ERROR_STOP=1 -f rollback.sql
sqlcheck "rehearsal rollback restores the live step exactly" "$FINGER" "$F0"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo 'PASS rehearsal rollback and reapply'
echo 'ALL COLLECTION WHEEL REHEARSAL CHECKS PASSED'
