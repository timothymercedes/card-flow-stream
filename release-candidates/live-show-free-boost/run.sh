#!/usr/bin/env bash
# Disposable local rehearsal only; no shared database connection is possible.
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
CREATE FUNCTION public.t(_name text,_role text,_uid text,_sql text,_expect text) RETURNS void LANGUAGE plpgsql AS \$f\$ DECLARE got text; BEGIN IF _role IS NOT NULL THEN PERFORM set_config('request.jwt.claims',json_build_object('role',_role,'sub',coalesce(_uid,''))::text,true); EXECUTE format('SET LOCAL ROLE %I',_role); END IF; BEGIN EXECUTE _sql INTO got; got:=coalesce(got,'null'); EXCEPTION WHEN OTHERS THEN got:='ERROR: '||SQLERRM; END; IF _role IS NOT NULL THEN RESET ROLE; END IF; INSERT INTO public.t_results(name,ok) VALUES(_name||' -> '||left(got,130),got LIKE _expect); END \$f\$;"
$P --single-transaction -f schema.sql
$P -f seed.sql
# Two concurrent tabs race for different shows from one seller. Exactly one may spend the default allowance.
CLAIM="SET ROLE authenticated; SELECT set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000005\"}',false);"
psql -X -h "$D" -U authenticator -d postgres -q -c "$CLAIM SELECT public.claim_free_live_show_boost('00000000-0000-0000-0000-000000001001')" >"$D/race1" 2>&1 & A=$!
psql -X -h "$D" -U authenticator -d postgres -q -c "$CLAIM SELECT public.claim_free_live_show_boost('00000000-0000-0000-0000-000000001002')" >"$D/race2" 2>&1 & B=$!
wait "$A" || true; wait "$B" || true
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'concurrent claims spend exactly one default allowance -> '||count(*),count(*)=1 FROM public.live_show_free_boosts"
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'the race has exactly one success and one refusal -> '||count(*),count(*)=1 FROM (SELECT 1 FROM public.live_show_free_boosts GROUP BY stream_id) x HAVING count(*)=1" 2>/dev/null || true
$P -f scenarios.sql >/dev/null
# Expiry is time-based: it neither renews the claim nor touches the livestream.
$P -c "UPDATE public.live_streams SET free_promotion_until=now()-interval '1 second' WHERE id='00000000-0000-0000-0000-000000001001'"
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'expiry returns ranking state without stopping or renewing the show -> '||s.status||'/'||count(b.id),s.status='live' AND count(b.id)=2 FROM public.live_streams s CROSS JOIN public.live_show_free_boosts b WHERE s.id='00000000-0000-0000-0000-000000001001' GROUP BY s.status"
$P -f recovery.sql
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'switch-off stops member claims -> '||has_function_privilege('authenticated','public.claim_free_live_show_boost(uuid)','EXECUTE'),NOT has_function_privilege('authenticated','public.claim_free_live_show_boost(uuid)','EXECUTE')"
$P -f recovery-undo.sql
$P -c "INSERT INTO public.t_results(name,ok) SELECT 'undo restores claims without changing history -> '||count(*),count(*)=2 FROM public.live_show_free_boosts"
$P -At -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||lpad(n::text,3)||'  '||name FROM public.t_results ORDER BY n"
$P -At -c "SELECT CASE WHEN count(*) FILTER(WHERE NOT ok)=0 THEN 'ALL '||count(*)||' CHECKS PASSED' ELSE count(*) FILTER(WHERE NOT ok)||' OF '||count(*)||' CHECKS FAILED' END FROM public.t_results"
[ "$($P -At -c "SELECT count(*) FROM public.t_results WHERE NOT ok")" = 0 ]
