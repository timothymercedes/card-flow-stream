#!/usr/bin/env bash
# Rehearses the Arena retirement on a throwaway local Postgres built from the structure-only snapshot of the
# live database (no live rows). The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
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

N=0
sqlcheck() { local got; got=$($P -At -c "$2"); N=$((N+1)); if [ "$got" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 -> got '$got' want '$3'"; exit 1; fi; }
# Runs one statement as a signed-in member (or a visitor) and reports "ok <rows>" or the refusal.
as() { local role="$1" uid="$2" sql="$3"; $P -At -v ON_ERROR_STOP=1 -c "begin; set local role $role; select set_config('request.jwt.claims', json_build_object('sub','$uid','role','$role')::text, true); select set_config('request.jwt.claim.sub','$uid', true); with x as ($sql returning 1) select 'ok ' || count(*) from x; commit;" 2>&1 | tail -n 1 | sed -E 's/^psql:.*ERROR: +//; s/^ERROR: +//'; }
want() { N=$((N+1)); if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 -> got '$2' want '$3'"; exit 1; fi; }

ANN=00000000-0000-4000-8000-0000000000a1; BEN=00000000-0000-4000-8000-0000000000b2
$P -v ON_ERROR_STOP=1 -v ann=$ANN -v ben=$BEN -f seed.sql
ROWS="select md5(coalesce(string_agg(t, '|' order by t),'')) from (select 'b' || md5(x::text) t from public.arena_battles x union all select 'c' || md5(x::text) from public.arena_companions x union all select 'g' || md5(x::text) from public.arena_badges x union all select 'p' || md5(x::text) from public.arena_feed_posts x union all select 'm' || md5(x::text) from public.arena_mission_claims x union all select 'u' || md5(x::text) from public.arena_user_cosmetics x) q"
# Everything outside the Arena tables' permissions: every other table's permissions, every rule, policy, trigger and function.
OTHER="select md5(coalesce((select string_agg(c.relname || ':' || coalesce(c.relacl::text,'') , ',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v') and c.relname not like 'arena%'),'')) || md5(coalesce((select string_agg(c.relname || ':' || c.relrowsecurity, ',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'),'')) || md5(coalesce((select string_agg(tablename || policyname || cmd || coalesce(qual,'') || coalesce(with_check,'') || roles::text, ',' order by tablename, policyname) from pg_policies where schemaname='public'),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace),'')) || md5(coalesce((select string_agg(c.relname || t.tgname || t.tgenabled::text, ',' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal),''))"
ARENA="select md5(string_agg(c.relname || ':' || coalesce(c.relacl::text,''), ',' order by c.relname)) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname like 'arena%'"
ROWS0=$($P -At -c "$ROWS"); OTHER0=$($P -At -c "$OTHER"); ARENA0=$($P -At -c "$ARENA")

echo "== before the change (as live today) =="
want "before: a member can post to the Arena feed" "$(as authenticated $ANN "insert into public.arena_feed_posts (user_id, caption) values ('$ANN','hello')")" "ok 1"
want "before: a member can record a mission claim for themselves" "$(as authenticated $ANN "insert into public.arena_mission_claims (user_id, mission_key) values ('$ANN','rehearsal')")" "ok 1"
want "before: a member can delete their own companion" "$(as authenticated $BEN "delete from public.arena_companions where user_id = '$BEN' and name = 'Spare'")" "ok 1"
ROWS0=$($P -At -c "$ROWS")

$P -v ON_ERROR_STOP=1 -f schema.sql
echo "== after the change =="
want "everything outside the Arena tables' permissions is unchanged (other tables, row security, policies, functions, triggers)" "$($P -At -c "$OTHER")" "$OTHER0"
sqlcheck "members and visitors hold no write permission on any Arena table" "select count(*) from pg_class c, unnest(array['anon','authenticated']) r, unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname like 'arena%' and has_table_privilege(r, c.oid, p)" "0"
sqlcheck "members can still read the same ten Arena tables as before" "select count(*) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname like 'arena%' and has_table_privilege('authenticated', c.oid, 'SELECT')" "10"
sqlcheck "all eleven Arena tables still exist" "select count(*) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname like 'arena%'" "11"
for t in arena_feed_posts:"insert into public.arena_feed_posts (user_id, caption) values ('$ANN','again')" \
         arena_mission_claims:"insert into public.arena_mission_claims (user_id, mission_key) values ('$ANN','rehearsal2')" \
         arena_feed_likes:"insert into public.arena_feed_likes (user_id, post_id) select '$ANN', id from public.arena_feed_posts limit 1" \
         arena_feed_comments:"insert into public.arena_feed_comments (user_id, post_id, body) select '$ANN', id, 'x' from public.arena_feed_posts limit 1" \
         arena_battles:"insert into public.arena_battles (challenger_id, challenger_companion_id) select '$ANN', id from public.arena_companions where user_id = '$ANN' limit 1" \
         arena_badges:"insert into public.arena_badges (user_id, badge_key) values ('$ANN','forged')" \
         arena_daily_claims:"insert into public.arena_daily_claims (user_id, challenge_key) values ('$ANN', 'rehearsal')" \
         arena_set_rewards:"delete from public.arena_set_rewards" \
         arena_seasons:"update public.arena_seasons set name = 'x'" \
         arena_user_cosmetics:"update public.arena_user_cosmetics set user_id = user_id where user_id = '$ANN'" \
         arena_companions:"delete from public.arena_companions where user_id = '$ANN'"; do
  tbl="${t%%:*}"; sql="${t#*:}"
  want "a member's attempt to change $tbl is refused" "$(as authenticated $ANN "$sql")" "permission denied for table $tbl"
  want "a visitor's attempt to change $tbl is refused" "$(as anon $ANN "$sql")" "permission denied for table $tbl"
done
want "a member still reads their own kept companions" "$($P -At -c "begin; set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub','$ANN','role','authenticated')::text, true); select count(*) from public.arena_companions where user_id = '$ANN'; commit;" | tail -n 1)" "2"
want "a member still reads their own kept badge" "$($P -At -c "begin; set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub','$ANN','role','authenticated')::text, true); select string_agg(badge_key, ',') from public.arena_badges where user_id = '$ANN'; commit;" | tail -n 1)" "first_win"
want "every Arena record is exactly as it was (no row removed or altered)" "$($P -At -c "$ROWS")" "$ROWS0"
sqlcheck "the server's own credential can still read the kept battles for the history page" "select count(*) from public.arena_battles" "2"

echo "== undo =="
$P -v ON_ERROR_STOP=1 -f recovery.sql
want "undo returns the Arena tables' permissions exactly to what they were" "$($P -At -c "$ARENA")" "$ARENA0"
want "undo leaves everything else unchanged" "$($P -At -c "$OTHER")" "$OTHER0"
want "undo keeps every Arena record" "$($P -At -c "$ROWS")" "$ROWS0"
$P -v ON_ERROR_STOP=1 -f schema.sql
sqlcheck "applying again after an undo closes writing again" "select count(*) from pg_class c, unnest(array['anon','authenticated']) r, unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname like 'arena%' and has_table_privilege(r, c.oid, p)" "0"
$P -v ON_ERROR_STOP=1 -f schema.sql
want "applying twice changes nothing further" "$($P -At -c "$ROWS")" "$ROWS0"
echo "ALL $N CHECKS PASSED"
