#!/usr/bin/env bash
# Private-call follower notice rehearsal on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
  W=$(mktemp -d); cp -r "$HERE" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$(basename "$HERE")/run.sh"
fi
cd "$HERE"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f setup.sql
n=0; sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then n=$((n+1)); echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
H="aaaaaaaa-0000-4000-8000-000000000001"
N="select count(*)||':'||coalesce(string_agg(body, '|' order by id),'') from public.notifications"
sqlcheck "the notice step matches the live source hash before rehearsal" "select md5(prosrc) from pg_proc where proname='notify_followers_on_live'" "$(cat live-hashes.txt)"
[ "$(diff <(sed 1d schema.sql) live-defs.sql | grep -c '^[<>]')" = 4 ] && { n=$((n+1)); echo "PASS sql  the fix differs from the live step only in its opening condition"; } || { echo 'FAIL unexpected difference'; exit 1; }
$P -c "insert into public.live_streams(seller_id,title,status,is_active,is_private) values ('$H','Secret call','live',true,true)"
sqlcheck "live fault reproduced: a private room going live tells followers its title" "$N" "1:host is live: Secret call"
$P -c "truncate public.notifications, public.live_streams"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
$P -c "insert into public.live_streams(seller_id,title,status,is_active,is_private) values ('$H','Secret call','live',true,true)"
sqlcheck "a private room created live sends no follower notice" "$N" "0:"
$P -c "insert into public.live_streams(id,seller_id,title,is_private) values ('bbbbbbbb-0000-4000-8000-000000000001','$H','Secret later',true); update public.live_streams set status='live', is_active=true where id='bbbbbbbb-0000-4000-8000-000000000001'"
sqlcheck "a private room started later sends no follower notice" "$N" "0:"
$P -c "insert into public.live_streams(seller_id,title,status,is_active,is_private) values ('$H','Open show','live',true,false)"
sqlcheck "a public show created live still notifies followers who asked, and only them" "select count(*)||':'||min(user_id::text)||':'||min(body)||':'||min(type) from public.notifications" "1:aaaaaaaa-0000-4000-8000-000000000002:host is live: Open show:seller_live"
$P -c "insert into public.live_streams(id,seller_id,title) values ('bbbbbbbb-0000-4000-8000-000000000002','$H','Open later'); update public.live_streams set status='live', is_active=true where id='bbbbbbbb-0000-4000-8000-000000000002'"
sqlcheck "a public show started later still notifies" "select count(*) from public.notifications where body='host is live: Open later'" "1"
$P -c "insert into public.live_streams(seller_id,title,status,is_active,is_private) values ('$H','Unset','live',true,null)"
sqlcheck "a show with no privacy value is treated as public, as before" "select count(*) from public.notifications where body='host is live: Unset'" "1"
$P -c "update public.live_streams set title='x' where id='bbbbbbbb-0000-4000-8000-000000000002'"
sqlcheck "no repeat notice while a show stays live" "select count(*) from public.notifications" "3"
$P -v ON_ERROR_STOP=1 -f rollback.sql
sqlcheck "rollback restores the live step exactly" "select md5(prosrc) from pg_proc where proname='notify_followers_on_live'" "$(cat live-hashes.txt)"
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
echo "ALL $n PRIVATE-CALL NOTICE REHEARSAL CHECKS PASSED"
