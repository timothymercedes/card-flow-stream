#!/usr/bin/env bash
# Rehearses the Group Messaging candidate on a throwaway local Postgres built from the structure-only snapshot
# of the live database (no live rows), then runs the app's own code (src/lib/groupChat.ts) through a real data
# API in front of it. The shared database is never contacted: managed connection settings are removed and both
# servers listen on local sockets/loopback only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  PGRST_BIN="$(nix shell nixpkgs#postgrest -c which postgrest)"
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  cp "$HERE/../../src/lib/groupChat.ts" "$W/$NAME/groupChat.ts"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PGRST_BIN="$PGRST_BIN" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'kill ${API_PID:-0} 2>/dev/null || true; pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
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
# As on the live site: live updates are published, the notifications table refuses unknown types, and the
# invented members accept in-app notices.
$P -v ON_ERROR_STOP=1 -f setup.sql

SECRET="rehearsal-only-secret-rehearsal-only-secret"; PORT=38019
cat > "$D/api.conf" <<CONF
db-uri = "postgres://authenticator@/postgres?host=$D"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $PORT
CONF
"$PGRST_BIN" "$D/api.conf" >"$D/api.log" 2>&1 & API_PID=$!
ready() { for i in $(seq 1 150); do curl -sf -o /dev/null "http://127.0.0.1:$PORT/" && return 0; sleep 0.4; done; echo "data API did not start"; tail -20 "$D/api.log"; exit 1; }
ready
app() { API_URL="http://127.0.0.1:$PORT" JWT_SECRET="$SECRET" PHASE="$1" bun app-check.ts; }
reload() { $P -c "NOTIFY pgrst, 'reload schema'"; sleep 2; ready; }
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }

# Everything that existed before: table permissions, row-security switches, every rule and every function.
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), ',' order by 1) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname !~ '^(_?chat_group_|create_chat_group|invite_to_chat_group|answer_chat_group|leave_chat_group|remove_chat_group|set_chat_group|transfer_chat_group|update_chat_group|send_chat_group|edit_chat_group|delete_chat_group|pin_chat_group|react_chat_group|mark_chat_group)'),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,''), ',' order by 1) from pg_policies where tablename !~ '^chat_group'),'')) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname !~ '^chat_group'"
BEFORE=$($P -At -c "$FINGER")

app before
$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$FINGER")
[ "$BEFORE" = "$AFTER" ] && echo "EXISTING PASS  every existing table permission, security switch, rule and function is unchanged by the candidate" || { echo "EXISTING FAIL  something existing changed"; exit 1; }
sqlcheck "signed-out visitors hold no permission on any group table" "select count(*) from information_schema.role_table_grants where table_schema='public' and table_name like 'chat_group%' and grantee in ('anon','PUBLIC')" "0"
sqlcheck "members hold read-only permission on groups, members, messages, reactions and the size setting" "select string_agg(distinct privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where table_schema='public' and table_name in ('chat_groups','chat_group_members','chat_group_messages','chat_group_reactions','chat_group_config') and grantee='authenticated'" "SELECT"
sqlcheck "members hold no permission at all on the edit history" "select count(*) from information_schema.role_table_grants where table_schema='public' and table_name='chat_group_message_history' and grantee='authenticated'" "0"
sqlcheck "row security is on for all seven tables" "select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'chat_group%' and relkind='r' and relrowsecurity" "7"
sqlcheck "internal helpers cannot be called by members or visitors" "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like '\_chat\_group\_%' and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))" "0"
sqlcheck "no step can be called by a signed-out visitor" "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname ~ 'chat_group' and has_function_privilege('anon', p.oid, 'EXECUTE')" "0"
reload; app applied
sqlcheck "the invitation notices were sent with an accepted type" "select (count(*) >= 5)::text || bool_and(type = 'message')::text from public.notifications where link = '/messages?tab=groups'" "truetrue"
sqlcheck "the mention notice reached the mentioned member only, with an accepted type" "select string_agg(distinct type || ':' || (select username from public.profiles where id = user_id), ',') from public.notifications where link like '/messages/group/%'" "mention:bob"
sqlcheck "what an edited, unsent and removed message said is kept for staff" "select string_agg(event || ':' || prev_content, ' | ' order by created_at) from public.chat_group_message_history where event in ('edited','unsent','removed')" "edited:hi ann | unsent:oops wrong chat | removed:hi ann!"
sqlcheck "pin and unpin were recorded" "select string_agg(event, ',' order by created_at) from public.chat_group_message_history where event in ('pinned','unpinned')" "pinned,unpinned"
sqlcheck "every open group has exactly one owner" "select count(*) from public.chat_groups g where g.closed_at is null and (select count(*) from public.chat_group_members m where m.group_id = g.id and m.role = 'owner' and m.status = 'active') <> 1" "0"
sqlcheck "the closed group kept its messages" "select count(*) > 0 from public.chat_group_messages m join public.chat_groups g on g.id = m.group_id where g.closed_at is not null" "t"
sqlcheck "live updates carry messages and memberships only (reactions and history are never published)" "select string_agg(tablename, ',' order by tablename) from pg_publication_tables where pubname='supabase_realtime' and tablename like 'chat_group%'" "chat_group_members,chat_group_messages"
sqlcheck "a reaction change moved the message's refresh marker" "select count(*) > 0 from public.chat_group_messages where reactions_at is not null" "t"
sqlcheck "no group message row was ever deleted" "select count(*) from public.chat_group_message_history h where not exists (select 1 from public.chat_group_messages m where m.id = h.message_id)" "0"

# Production undo keeps every record: close, prove closed, reopen, prove the records are still there.
ROWS="select md5(coalesce((select string_agg(x::text, ',' order by x.id) from public.chat_groups x),'') || coalesce((select string_agg(x::text, ',' order by x.group_id, x.user_id) from public.chat_group_members x),'') || coalesce((select string_agg(x::text, ',' order by x.id) from public.chat_group_messages x),'') || coalesce((select string_agg(x::text, ',' order by x.id) from public.chat_group_message_history x),''))"
R1=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery.sql; reload; app closed
R2=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql; reload; app reopened
R3=$($P -At -c "$ROWS")
[ "$R1" = "$R2" ] && [ "$R2" = "$R3" ] && echo "RECOVERY PASS  closing and reopening kept every group, member, message and history record (row fingerprints equal)" || { echo "RECOVERY FAIL  records changed"; exit 1; }
REOPENED=$($P -At -c "$FINGER"); [ "$REOPENED" = "$BEFORE" ] && echo "RECOVERY PASS  existing objects still unchanged after closing and reopening" || { echo "RECOVERY FAIL  something existing changed"; exit 1; }

# Rehearsal-only rollback: refuses while groups exist; on an empty rehearsal it removes everything and the
# candidate applies again.
if $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then echo "ROLLBACK FAIL  it ran although groups exist"; exit 1; else echo "ROLLBACK PASS  refuses to run while groups exist"; fi
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.chat_group_message_history; TRUNCATE public.chat_groups CASCADE"
$P -v ON_ERROR_STOP=1 -f rollback.sql
GONE=$($P -At -c "$FINGER"); LEFT=$($P -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'chat_group%'")
[ "$GONE" = "$BEFORE" ] && [ "$LEFT" = "0" ] && echo "ROLLBACK PASS  an empty rehearsal returns exactly to the starting state" || { echo "ROLLBACK FAIL"; exit 1; }
$P -v ON_ERROR_STOP=1 -f schema.sql && echo "REAPPLY PASS  the candidate applies again after rollback"
echo "GROUP MESSAGING REHEARSAL COMPLETE"
