#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
  PGRST_BIN="$(nix shell nixpkgs#postgrest -c which postgrest)"
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W/"; cp "$HERE/../../src/lib/memberDrafts.ts" "$W/member-drafts/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PGRST_BIN="$PGRST_BIN" NODE_PATH=/dev-server/node_modules bash "$W/member-drafts/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; D=$(mktemp -d)
trap 'kill ${API_PID:-0} 2>/dev/null || true; pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -f "$S/harness-pre.sql"
gunzip -c "$S/snapshot-tables.sql.gz" > "$D/tables.sql"; gunzip -c "$S/snapshot-functions.sql.gz" > "$D/functions.sql"
for pass in 1 2; do
  "${P[@]}" -v ON_ERROR_STOP=0 -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' "${P[@]}" -v ON_ERROR_STOP=0 -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
"${P[@]}" -f "$S/snapshot-orders-rules.sql"; "${P[@]}" -f "$S/harness-post.sql"
FINGER="select md5(coalesce(string_agg(c.relname||':'||coalesce(c.relacl::text,'')||':'||c.relrowsecurity,',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text||md5(p.prosrc),',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('t','read_member_drafts','save_member_draft','remove_member_draft')),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname not in ('t_results','member_drafts')"
BEFORE=$("${P[@]}" -At -c "$FINGER")
SECRET='local-draft-rehearsal-only-secret-716'; PORT=38019
cat > "$D/api.conf" <<CONF
db-uri = "postgres://authenticator@/postgres?host=$D"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $PORT
CONF
"$PGRST_BIN" "$D/api.conf" >"$D/api.log" 2>&1 & API_PID=$!
ready() { for i in $(seq 1 100); do curl -sf -o /dev/null "http://127.0.0.1:$PORT/" && return 0; sleep 0.3; done; tail -20 "$D/api.log"; exit 1; }
app() { API_URL="http://127.0.0.1:$PORT" JWT_SECRET="$SECRET" PHASE="$1" bun app-check.ts; }
reload() { "${P[@]}" -c "NOTIFY pgrst, 'reload schema'"; sleep 1; ready; }
ready; app before
"${P[@]}" -f schema.sql
[ "$BEFORE" = "$("${P[@]}" -At -c "$FINGER")" ] || { echo 'FAIL existing schema changed'; exit 1; }
echo 'PASS existing tables, permissions and functions unchanged'
"${P[@]}" <<'SQL'
CREATE TABLE public.t_results(n serial,name text,ok boolean);
CREATE FUNCTION public.t(_name text,_role text,_uid text,_sql text,_expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims',json_build_object('role',_role,'sub',coalesce(_uid,''))::text,true);
  EXECUTE format('SET LOCAL ROLE %I',_role);
  BEGIN EXECUTE _sql INTO got; got:=coalesce(got,'null'); EXCEPTION WHEN OTHERS THEN got:='ERROR: '||SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name,ok) VALUES(_name||' -> '||left(got,100),got=_expect);
END $f$;
SQL
"${P[@]}" -f scenarios.sql >/dev/null
"${P[@]}" -At -c "select case when ok then 'PASS ' else 'FAIL ' end||name from public.t_results order by n"
[ "$("${P[@]}" -At -c 'select count(*) from public.t_results where not ok')" = 0 ]
echo "PASS $("${P[@]}" -At -c 'select count(*) from public.t_results') exact database assertions"
# Two devices compete to replace the same revision. Exactly one saves, one sees the exact conflict.
for side in 1 2; do
  "${P[@]}" >"$D/race-$side.out" 2>&1 <<SQL &
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-0000000000a1"}',true);
SELECT public.save_member_draft('aaaaaaaa-0000-4000-8000-000000000020','reel','{"caption":"device-$side"}',1,'cccccccc-0000-4000-8000-00000000000$side')->>'version';
COMMIT;
SQL
  eval "PID$side=$!"
done
wait "$PID1" || true; wait "$PID2" || true
CONFLICTS=$(grep -l 'ERROR:  Draft changed on another device' "$D"/race-*.out | wc -l)
[ "$CONFLICTS" = 1 ] && [ "$("${P[@]}" -At -c "select version from public.member_drafts where kind='reel'")" = 2 ] || { cat "$D"/race-*.out; exit 1; }
echo 'PASS concurrent devices: one save, one exact conflict, no lost update'
reload; app applied
ROWS="select md5(coalesce(string_agg(d::text,',' order by d.user_id,d.id),'')) from public.member_drafts d"
R1=$("${P[@]}" -At -c "$ROWS")
"${P[@]}" -f recovery.sql
reload; app closed
"${P[@]}" -c "select public.t('closed read refused','authenticated','aaaaaaaa-0000-4000-8000-0000000000a1','select public.read_member_drafts(null)','ERROR: permission denied for function read_member_drafts')" >/dev/null
R2=$("${P[@]}" -At -c "$ROWS")
"${P[@]}" -f recovery-undo.sql; reload; app reopened; R3=$("${P[@]}" -At -c "$ROWS")
[ "$R1" = "$R2" ] && [ "$R2" = "$R3" ]; [ "$("${P[@]}" -At -c 'select count(*) from public.t_results where not ok')" = 0 ]
echo 'PASS production recovery refuses reads and keeps every draft/tombstone unchanged'
if "${P[@]}" -f rollback.sql >"$D/rollback.out" 2>&1; then echo 'FAIL rollback allowed with records'; exit 1; fi
grep -q 'Rollback refused: draft records exist' "$D/rollback.out"
echo 'PASS destructive rehearsal rollback refuses records'
"${P[@]}" -c 'DELETE FROM public.member_drafts' # Throwaway local fixtures only.
"${P[@]}" -f rollback.sql; "${P[@]}" -f schema.sql
echo 'PASS empty rehearsal rollback and reapply'