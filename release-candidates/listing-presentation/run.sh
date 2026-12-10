#!/usr/bin/env bash
# Disposable local rehearsal; no shared database connection is possible.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; D=$(mktemp -d)
trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $P -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -f $S/harness-post.sql
$P -c "CREATE TABLE public.t_results(n serial,name text,ok boolean); GRANT ALL ON public.t_results,public.t_results_n_seq TO authenticator,anon,authenticated,service_role;
CREATE FUNCTION public.t(_name text,_role text,_sql text,_expect text) RETURNS void LANGUAGE plpgsql AS \$f\$ DECLARE got text; BEGIN EXECUTE format('SET LOCAL ROLE %I',_role); BEGIN EXECUTE _sql INTO got; got:=coalesce(got,'null'); EXCEPTION WHEN OTHERS THEN got:='ERROR: '||SQLERRM; END; RESET ROLE; INSERT INTO public.t_results(name,ok) VALUES(_name||' -> '||left(got,120),got LIKE _expect); END \$f\$;"
$P --single-transaction -f schema.sql
$P -f seed.sql
$P -f scenarios.sql
$P -f recovery.sql
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'switch-off refuses visitor and member reads -> '||count(*),count(*)=0 FROM (SELECT has_function_privilege(r::text,'public.public_listing_presentation(uuid[])','EXECUTE') ok FROM (VALUES('anon'),('authenticated')) AS roles(r)) x WHERE ok"
$P -f recovery-undo.sql
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'undo restores the visitor read -> '||count(*),count(*)=1 FROM public.public_listing_presentation(array['00000000-0000-0000-0000-000000000901']::uuid[])"
$P -At -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||lpad(n::text,3)||'  '||name FROM public.t_results ORDER BY n"
$P -At -c "SELECT CASE WHEN count(*) FILTER(WHERE NOT ok)=0 THEN 'ALL '||count(*)||' CHECKS PASSED' ELSE count(*) FILTER(WHERE NOT ok)||' CHECKS FAILED' END FROM public.t_results"
[ "$($P -At -c "SELECT count(*) FROM public.t_results WHERE NOT ok")" = 0 ]
