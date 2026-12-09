#!/usr/bin/env bash
# Rehearses group chat photos, videos, documents and voice messages on a throwaway local Postgres built from the
# structure-only snapshot plus the Group Messaging and Message rules steps that are live today.
# The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../group-messaging" "$HERE/../messaging-rules" "$W"/
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; G=../group-messaging; M=../messaging-rules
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
$P -v ON_ERROR_STOP=1 -f $G/setup.sql
$P -v ON_ERROR_STOP=1 -f $G/schema.sql
$P -v ON_ERROR_STOP=1 -f $M/setup.sql
$P -v ON_ERROR_STOP=1 -f $M/schema.sql
sqlcheck() { local got; got=$($P -At -c "$2"); if [ "$got" = "$3" ]; then echo "PASS sql  $1"; else echo "FAIL sql  $1 -> got $got want $3"; exit 1; fi; }
# The live steps this candidate relies on must be, in the rehearsal, exactly what runs live today (hashes read from the live database).
LIVE="$(cat live-hashes.txt)"
sqlcheck "before: the group steps in the rehearsal are byte-for-byte the ones live today" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('_chat_group_actor','_chat_group_role','send_chat_group_message','edit_chat_group_message','delete_chat_group_message')" "$LIVE"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.objects (bucket_id text, name text);
INSERT INTO storage.objects VALUES
  ('message-attachments', 'aaaaaaaa-0000-4000-8000-0000000000aa/groups/90000000-0000-4000-8000-000000000001/annphoto01.png'),
  ('message-attachments', 'aaaaaaaa-0000-4000-8000-0000000000aa/groups/90000000-0000-4000-8000-000000000001/annvoice01.webm'),
  ('message-attachments', 'bbbbbbbb-0000-4000-8000-0000000000bb/groups/90000000-0000-4000-8000-000000000001/bobvoice01.webm'),
  ('message-attachments', 'bbbbbbbb-0000-4000-8000-0000000000bb/groups/90000000-0000-4000-8000-000000000001/bobsfile01.png');
SET session_replication_role = replica;
INSERT INTO public.chat_groups (id, name, owner_id, created_by, closed_at) VALUES
  ('90000000-0000-4000-8000-000000000001', 'Card friends', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'aaaaaaaa-0000-4000-8000-0000000000aa', NULL),
  ('90000000-0000-4000-8000-000000000002', 'Closed group', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'aaaaaaaa-0000-4000-8000-0000000000aa', now());
INSERT INTO public.chat_group_members (group_id, user_id, role, status, joined_at) VALUES
  ('90000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'owner', 'active', now()),
  ('90000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'member', 'active', now()),
  ('90000000-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-0000000000cc', 'member', 'removed', now()),
  ('90000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'owner', 'active', now());
INSERT INTO public.chat_group_messages (id, group_id, sender_id, sender_username, kind, content) VALUES
  ('91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'text', 'hello'),
  ('91000000-0000-4000-8000-000000000009', '90000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'text', 'other group');
SET session_replication_role = DEFAULT;
SQL
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname <> 'send_chat_group_media'),'')) || md5(coalesce((select string_agg(schemaname || tablename || policyname || cmd || coalesce(qual,'') || coalesce(with_check,''), ',' order by schemaname, tablename, policyname) from pg_policies),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'"
ROWS="select md5(coalesce(string_agg(id::text || kind || content || coalesce(share::text,'') || coalesce(deleted_at::text,''), ',' order by id),'')) from public.chat_group_messages"
BEFORE=$($P -At -c "$FINGER"); ROWS0=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "PASS sql  existing tables, permissions, rules, triggers and every existing step are unchanged" || { echo "FAIL existing structure changed"; exit 1; }
sqlcheck "existing messages are untouched" "$ROWS" "$ROWS0"
sqlcheck "guests cannot call the new step" "select has_function_privilege('anon', 'public.send_chat_group_media(uuid,jsonb,uuid)', 'EXECUTE')" "f"
$P -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got = _expect);
END $f$;
SQL
$P -v ON_ERROR_STOP=1 -f scenarios.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from public.t_results order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
echo "PASS $($P -At -c 'select count(*) from public.t_results') exact database assertions"
# Two devices send the same uploaded file at once: exactly one message.
$P -c "INSERT INTO storage.objects VALUES ('message-attachments', 'bbbbbbbb-0000-4000-8000-0000000000bb/groups/90000000-0000-4000-8000-000000000001/racefile01.png')"
for side in 1 2; do
  $P >"$D/race-$side.out" 2>&1 <<'SQL' &
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"bbbbbbbb-0000-4000-8000-0000000000bb"}', true);
SELECT public.send_chat_group_media('90000000-0000-4000-8000-000000000001', '{"path":"bbbbbbbb-0000-4000-8000-0000000000bb/groups/90000000-0000-4000-8000-000000000001/racefile01.png","mime":"image/png","size":10}');
COMMIT;
SQL
  eval "PID$side=$!"
done
wait "$PID1" || true; wait "$PID2" || true
sqlcheck "two simultaneous sends of one file make exactly one message" "select count(*) from public.chat_group_messages where attachment->>'path' like '%racefile01.png'" "1"
# Switch-off keeps every record; undo restores sending; the rehearsal-only rollback refuses while records exist.
KEEP="select count(*) || ':' || md5(string_agg(id::text || coalesce(attachment::text,''), ',' order by id)) from public.chat_group_messages"
K0=$($P -At -c "$KEEP")
$P -v ON_ERROR_STOP=1 -f recovery.sql
sqlcheck "after switch-off members cannot send files" "select has_function_privilege('authenticated', 'public.send_chat_group_media(uuid,jsonb,uuid)', 'EXECUTE')" "f"
sqlcheck "switch-off kept every message and file record" "$KEEP" "$K0"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
sqlcheck "undo restores sending" "select has_function_privilege('authenticated', 'public.send_chat_group_media(uuid,jsonb,uuid)', 'EXECUTE')" "t"
if $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>"$D/rb.err"; then echo "FAIL rollback ran with records present"; exit 1; fi
grep -q "Group file messages exist: use recovery.sql" "$D/rb.err" && echo "PASS sql  rehearsal rollback refuses while file messages exist"
$P -v ON_ERROR_STOP=1 -c "DELETE FROM public.chat_group_messages WHERE attachment IS NOT NULL; DROP FUNCTION public.t(text,text,text,text,text); DROP TABLE public.t_results" -f rollback.sql >/dev/null
sqlcheck "with no file messages the rollback restores the original structure" "$FINGER" "$BEFORE"
echo "ALL GROUP MEDIA REHEARSAL CHECKS PASSED"
