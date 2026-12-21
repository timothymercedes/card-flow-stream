#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/candidate"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups bash "$W/candidate/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses='' -c wal_level=logical" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f "$HERE/setup.sql"; "${P[@]}" -f "$HERE/schema.sql"; "${P[@]}" -f "$HERE/scenarios.sql" >/dev/null
# Concurrent retries and replacements run only against the local socket above.
for n in 1 2; do
 "${P[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false); select request_member_ko('10000000-0000-0000-0000-000000000001')" > "$D/request-$n" 2>&1 &
 jobs[$n]=$!
done
wait "${jobs[1]}"; wait "${jobs[2]}"
"${P[@]}" -c "insert into checks select 'Concurrent request retries create one pending row',count(*)=1,count(*)::text from ko_requests where from_seller_id='00000000-0000-0000-0000-000000000005' and to_stream_id='10000000-0000-0000-0000-000000000001' and status='pending'"
for n in 1 2; do
 "${P[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false); select post_live_chat_note('10000000-0000-0000-0000-000000000001','Concurrent note $n',1)" > "$D/note-$n" 2>&1 &
 jobs[$n]=$!
done
wait "${jobs[1]}"; wait "${jobs[2]}"
"${P[@]}" -c "insert into checks select 'Concurrent replacements leave one current note',count(*)=1,count(*)::text from live_chat_notes where stream_id='10000000-0000-0000-0000-000000000001' and cleared_at is null; insert into checks select 'Concurrent replacements retain both records',count(*)=2,count(*)::text from live_chat_notes where content like 'Concurrent note %'; update before_recovery set requests=(select md5(string_agg(row_to_json(k)::text,',' order by id)) from ko_requests k),notes=(select md5(string_agg(row_to_json(n)::text,',' order by id)) from live_chat_notes n)"
"${P[@]}" -f "$HERE/recovery.sql"
"${P[@]}" -c "insert into checks select 'Recovery preserves all records', (select md5(string_agg(row_to_json(k)::text,',' order by id)) from ko_requests k)=(select requests from before_recovery) and (select md5(string_agg(row_to_json(n)::text,',' order by id)) from live_chat_notes n)=(select notes from before_recovery), 'identical fingerprints'"
"${P[@]}" -f "$HERE/recovery-undo.sql"
"${P[@]}" -At -c "select case when ok then 'PASS ' else 'FAIL ' end||name||case when ok then '' else ' ['||coalesce(got,'NULL')||']' end from checks; select count(*)||' checks, '||count(*) filter(where not ok)||' failed' from checks"
"${P[@]}" -At -c "select 1 / case when count(*) filter(where not ok)=0 then 1 else 0 end from checks" >/dev/null
