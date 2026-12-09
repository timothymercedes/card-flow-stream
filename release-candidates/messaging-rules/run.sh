#!/usr/bin/env bash
# Rehearses the messaging rules (three-minute edit/unsend, Delete for me, group delivery marks) on a throwaway
# local Postgres built from the structure-only snapshot of the live database plus the Group Messaging step
# that is live today, then runs checks through a real data API. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  PGRST_BIN="$(nix shell nixpkgs#postgrest -c which postgrest)"
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../group-messaging" "$W"/
  cp "$HERE/../../src/lib/groupChat.ts" "$W/$NAME/groupChat.ts"
  cp "$HERE/../../src/lib/messageRules.ts" "$W/$NAME/messageRules.ts"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PGRST_BIN="$PGRST_BIN" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; G=../group-messaging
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
$P -v ON_ERROR_STOP=1 -f $G/setup.sql
$P -v ON_ERROR_STOP=1 -f $G/schema.sql   # Group Messaging as it is live today (applied as 0152)
$P -v ON_ERROR_STOP=1 -f setup.sql

SECRET="rehearsal-only-secret-rehearsal-only-secret"; PORT=38021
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

# The four steps this candidate changes must be, in the rehearsal, exactly what runs live today (hashes read
# from the live database on Dec 9 2026), so the recovery is proven to restore what is really running.
LIVE="delete_chat_group_message:1eb2e6999c33d21ad71d440c964c3fe8,dm_edit:f50f0260258f82890fa454e65d57ea28,dm_unsend:86e70a901e16663eb6ec1d7f940920b3,edit_chat_group_message:8420143d0188b236189d699081017337"
FOUR="select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('dm_edit','dm_unsend','edit_chat_group_message','delete_chat_group_message')"
FOURACL="select md5(string_agg(proname || coalesce(proacl::text,'') || prosecdef::text || oid::regprocedure::text, ',' order by proname)) from pg_proc where pronamespace='public'::regnamespace and proname in ('dm_edit','dm_unsend','edit_chat_group_message','delete_chat_group_message')"
sqlcheck "before: the four steps in the rehearsal are byte-for-byte the ones live today" "$FOUR" "$LIVE"
ACL0=$($P -At -c "$FOURACL")

# (Inside an aggregate, ORDER BY 1 sorts by the constant 1, not the first column: every list is ordered by name.)
# Everything else that exists: table permissions, row-security switches, every rule and every other function.
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not in ('dm_edit','dm_unsend','edit_chat_group_message','delete_chat_group_message','message_hide_allowed','message_hidden_limit','mark_chat_groups_delivered','chat_group_receipts')),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,''), ',' order by schemaname, tablename, policyname) from pg_policies where tablename <> 'message_hidden_for_me'),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname::text || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like '%message_hidden_for_me'),'')) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('message_hidden_for_me','chat_group_members')"
MEMBERS="select (select string_agg(r || ':' || p || ':' || has_table_privilege(r, 'public.chat_group_members', p), ',' order by r, p) from unnest(array['anon','authenticated','service_role']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) p) || '|' || (select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.chat_group_members'::regclass and attnum > 0 and not attisdropped)"
BEFORE=$($P -At -c "$FINGER"); MEMBERS0=$($P -At -c "$MEMBERS")

$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$FINGER")
[ "$BEFORE" = "$AFTER" ] && echo "EXISTING PASS  every other table permission, security switch, rule, trigger and function is unchanged by the candidate" || { echo "EXISTING FAIL  something else changed"; exit 1; }
[ "$ACL0" = "$($P -At -c "$FOURACL")" ] && echo "EXISTING PASS  the four changed steps keep the same callers and the same signatures" || { echo "EXISTING FAIL  callers or signatures of the four steps changed"; exit 1; }
sqlcheck "signed-out visitors hold no permission on the hidden-message list" "select count(*) from information_schema.role_table_grants where table_schema='public' and table_name='message_hidden_for_me' and grantee in ('anon','PUBLIC')" "0"
sqlcheck "members may read, add and remove their own entries, never edit them" "select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where table_schema='public' and table_name='message_hidden_for_me' and grantee='authenticated'" "DELETE,INSERT,SELECT"
sqlcheck "row security is on for the hidden-message list" "select relrowsecurity from pg_class where oid='public.message_hidden_for_me'::regclass" "t"
sqlcheck "no new function can be called by a signed-out visitor" "select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('message_hide_allowed','message_hidden_limit','mark_chat_groups_delivered','chat_group_receipts') and has_function_privilege('anon', p.oid, 'EXECUTE')" "0"
sqlcheck "the list-size guard cannot be called by members" "select has_function_privilege('authenticated', 'public.message_hidden_limit()', 'EXECUTE')" "f"
sqlcheck "members hold no whole-table read on membership rows any more" "select has_table_privilege('authenticated', 'public.chat_group_members', 'SELECT')" "f"
sqlcheck "members can read exactly the eight public membership columns" "select string_agg(column_name, ',' order by column_name) from information_schema.column_privileges where table_schema='public' and table_name='chat_group_members' and grantee='authenticated' and privilege_type='SELECT'" "created_at,group_id,invited_by,joined_at,role,status,status_at,user_id"

reload; $P -v ON_ERROR_STOP=1 -f seed.sql; app applied
sqlcheck "what an edited or unsent private message said is kept as evidence" "select string_agg(event || ':' || prev_content, ' | ' order by created_at, event) from public.message_evidence where scope='dm'" "edited:fresh one | edited:a minute old | unsent:fresh to unsend"
sqlcheck "refused edits and unsends left no evidence row and changed nothing" "select count(*) from public.message_evidence where message_id in ('d0000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000005')" "0"
sqlcheck "no private message row was deleted" "select count(*) from public.direct_messages" "6"
$P -v ON_ERROR_STOP=1 -f backdate.sql; app late
sqlcheck "group history keeps the unsent and the removed message" "select string_agg(event || ':' || prev_content, ' | ' order by event, prev_content) from public.chat_group_message_history where event in ('unsent','removed')" "removed:bob moderated (old) | unsent:bob fresh"
sqlcheck "the 5,000-entry limit is enforced" "with x as (insert into public.message_hidden_for_me(user_id, scope, message_id) select 'dddddddd-0000-4000-8000-0000000000dd', 'dm', gen_random_uuid() from generate_series(1, 5000) returning 1) select count(*) from x" "5000"
if $P -v ON_ERROR_STOP=1 -c "insert into public.message_hidden_for_me(user_id, scope, message_id) values ('dddddddd-0000-4000-8000-0000000000dd', 'dm', gen_random_uuid())" >/dev/null 2>&1; then echo "FAIL sql  entry 5,001 was accepted"; exit 1; else echo "PASS sql  entry 5,001 is refused"; fi
$P -v ON_ERROR_STOP=1 -c "delete from public.message_hidden_for_me where user_id = 'dddddddd-0000-4000-8000-0000000000dd'"

# Production undo keeps every record: close, prove the live definitions are back, reopen, prove records kept.
ROWS="select md5(coalesce((select string_agg(x::text, ',' order by x.user_id, x.scope, x.message_id) from public.message_hidden_for_me x),'') || coalesce((select string_agg(x.id::text || x.content || coalesce(x.deleted_at::text,''), ',' order by x.id) from public.chat_group_messages x),'') || coalesce((select string_agg(x::text, ',' order by x.id) from public.message_evidence x),'') || coalesce((select string_agg(x::text, ',' order by x.id) from public.chat_group_message_history x),''))"
R1=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery.sql; reload
R2=$($P -At -c "$ROWS")
sqlcheck "recovery: the four steps are again byte-for-byte the ones live today" "$FOUR" "$LIVE"
[ "$ACL0" = "$($P -At -c "$FOURACL")" ] && echo "RECOVERY PASS  the four steps keep the same callers" || { echo "RECOVERY FAIL  callers changed"; exit 1; }
sqlcheck "recovery: members have the earlier read permission on membership rows" "select has_table_privilege('authenticated', 'public.chat_group_members', 'SELECT')" "t"
app closed
R2B=$($P -At -c "$ROWS")   # the closed-phase check itself edits one message under the earlier rule
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "RECOVERY PASS  everything else is still unchanged" || { echo "RECOVERY FAIL  something else changed"; exit 1; }
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql; reload
R3=$($P -At -c "$ROWS")
app reopened
[ "$R1" = "$R2" ] && [ "$R2B" = "$R3" ] && echo "RECOVERY PASS  closing and reopening kept every hidden-message, message, evidence and history record (row fingerprints equal)" || { echo "RECOVERY FAIL  records changed"; exit 1; }

# Rehearsal-only rollback: refuses while records exist; on an empty rehearsal it returns exactly to today.
if $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>&1; then echo "ROLLBACK FAIL  it ran although hidden-message records exist"; exit 1; else echo "ROLLBACK PASS  refuses to run while hidden-message records exist"; fi
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.message_hidden_for_me"
$P -v ON_ERROR_STOP=1 -f rollback.sql
sqlcheck "rollback: the four steps are again byte-for-byte the ones live today" "$FOUR" "$LIVE"
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && [ "$MEMBERS0" = "$($P -At -c "$MEMBERS")" ] && [ "$($P -At -c "select to_regclass('public.message_hidden_for_me') is null")" = "t" ] && echo "ROLLBACK PASS  an empty rehearsal returns exactly to the starting state" || { echo "ROLLBACK FAIL"; exit 1; }
$P -v ON_ERROR_STOP=1 -f schema.sql && echo "REAPPLY PASS  the candidate applies again after rollback"
echo "MESSAGING RULES REHEARSAL COMPLETE"
