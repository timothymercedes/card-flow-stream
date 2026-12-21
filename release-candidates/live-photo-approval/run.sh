#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/candidate"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups bash "$W/candidate/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f "$HERE/setup.sql"; "${P[@]}" -f "$HERE/schema.sql"; "${P[@]}" -f "$HERE/scenarios.sql" >/dev/null
# Two reviewers answer the same photo at the same moment: exactly one decision is kept.
A=(-c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)")
"${P[@]}" "${A[@]}" -c "select review_live_chat_photo('30000000-0000-0000-0000-000000000003',true)" > "$D/r1" 2>&1 &
j1=$!
"${P[@]}" "${A[@]}" -c "select review_live_chat_photo('30000000-0000-0000-0000-000000000003',false)" > "$D/r2" 2>&1 &
j2=$!
wait "$j1"; wait "$j2"
"${P[@]}" -c "insert into checks select 'Simultaneous decisions keep exactly one',image_status in ('approved','declined') and image_reviewed_by is not null,image_status from chat_messages where id='30000000-0000-0000-0000-000000000003'; update before_recovery set f=(select md5(string_agg(row_to_json(c)::text,',' order by id)) from chat_messages c)"
"${P[@]}" -f "$HERE/recovery.sql"
"${P[@]}" -c "insert into checks select 'Recovery keeps every message and decision',(select md5(string_agg(row_to_json(c)::text,',' order by id)) from chat_messages c)=(select f from before_recovery),'identical fingerprints'"
"${P[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false); select test('Recovery closes the review entry point',\$\$select review_live_chat_photo('30000000-0000-0000-0000-000000000003',true)\$\$,'ERROR:permission denied for function review_live_chat_photo'); select test('After recovery photos post as before',\$\$insert into chat_messages(stream_id,user_id,username,content,image_path) values('10000000-0000-0000-0000-000000000001',auth.uid(),'Member','photo','live/a/b/photo0007') returning coalesce(image_status,'none')\$\$,'none')"
"${P[@]}" -f "$HERE/recovery-undo.sql"
"${P[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false); select test('Switching back on holds photos again',\$\$insert into chat_messages(stream_id,user_id,username,content,image_path) values('10000000-0000-0000-0000-000000000001',auth.uid(),'Member','photo','live/a/b/photo0008') returning image_status\$\$,'pending')"
"${P[@]}" -At -c "select case when ok then 'PASS ' else 'FAIL ' end||name||case when ok then '' else ' ['||coalesce(got,'NULL')||']' end from checks; select count(*)||' checks, '||count(*) filter(where not ok)||' failed' from checks"
"${P[@]}" -At -c "select 1 / case when count(*) filter(where not ok)=0 then 1 else 0 end from checks" >/dev/null
