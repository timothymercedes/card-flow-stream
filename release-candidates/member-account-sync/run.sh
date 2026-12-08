#!/usr/bin/env bash
# Rehearses the member account sync candidate on a throwaway local Postgres built from the structure-only
# snapshot of the live database (no live rows), then runs the app's own sync code through a real data API in
# front of it. The shared database is never contacted: managed connection settings are removed and both
# servers listen on local sockets/loopback only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  PGRST_BIN="$(nix shell nixpkgs#postgrest -c which postgrest)"
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/
  cp "$HERE/../../src/lib/accountSync.ts" "$W/$NAME/accountSync.ts"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" PGRST_BIN="$PGRST_BIN" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'kill ${API_PID:-0} 2>/dev/null || true; pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
$P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END \$f\$;"

# The data API the app talks to, in front of the throwaway database only.
SECRET="rehearsal-only-secret-rehearsal-only-secret"; PORT=38017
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

FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc), ',' order by 1) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not in ('t','member_saved_items_limit')),'')) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('t_results','member_synced_state','member_saved_items')"
BEFORE=$($P -At -c "$FINGER")

app before
$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$FINGER")
[ "$BEFORE" = "$AFTER" ] && echo "EXISTING PASS  every existing table permission, security switch and function is unchanged by the candidate" || { echo "EXISTING FAIL  something existing changed"; exit 1; }
$M -f scenarios.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f limit.sql >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' DATABASE CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' DATABASE CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = "0" ]
reload; app applied

# Production undo keeps every record: close, prove closed, reopen, prove the records are still there.
$P -v ON_ERROR_STOP=1 -c "insert into public.member_saved_items values ('aaaaaaaa-0000-4000-8000-0000000000a1','post','keep-1')"
ROWS="select md5(coalesce((select string_agg(s::text, ',' order by s.user_id, s.kind) from public.member_synced_state s),'') || coalesce((select string_agg(i::text, ',' order by i.user_id, i.source, i.item_id) from public.member_saved_items i),''))"
R1=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery.sql; reload; app closed
R2=$($P -At -c "$ROWS")
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql; reload; app reopened
R3=$($P -At -c "$ROWS")
[ "$R1" = "$R2" ] && [ "$R2" = "$R3" ] && echo "RECOVERY PASS  closing and reopening kept every saved record (row fingerprints equal)" || { echo "RECOVERY FAIL  records changed"; exit 1; }

# Rehearsal-only rollback and re-apply.
$P -v ON_ERROR_STOP=1 -f rollback.sql
[ "$($P -At -c "$FINGER")" = "$BEFORE" ] && [ -z "$($P -At -c "select to_regclass('public.member_synced_state')")" ] && echo "ROLLBACK PASS  both tables removed and everything existing is as before" || { echo "ROLLBACK FAIL"; exit 1; }
$P -v ON_ERROR_STOP=1 -f schema.sql
echo "REAPPLY PASS  schema applies again after rollback"
