#!/usr/bin/env bash
# Rehearses the Master Platform Improvement database candidates on a throwaway local Postgres built from the
# structure-only snapshot of the live database (real columns and functions, no live rows). The shared database
# is never contacted: all managed connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" ONLY="${ONLY:-}" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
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
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END \$f\$;"
$P -v ON_ERROR_STOP=1 -f setup.sql
for f in schema/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f"; done
# New tables get the same broad default privileges the hosted platform gives; the candidates must have removed them.
for f in seed/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
for f in scenarios/*.sql; do $M -f "$f" >/dev/null; done
[ -f races.sh ] && . ./races.sh
# Production recovery: switch off and keep everything, then switch back on.
$P -v ON_ERROR_STOP=1 -f recovery-fingerprint.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-g-live-payout-check.sql >/dev/null
$M -f scenarios-recovery.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f schema/07_seller_processing_payout.sql >/dev/null
$M -f scenarios-recovery-undo.sql >/dev/null
# The destructive full undo must refuse to run while records exist (it is allowed only inside this rehearsal).
if $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null 2>"$D/guard.err"; then G=false; else grep -q 'Refused: ' "$D/guard.err" && G=true || G=false; fi
$P -v ON_ERROR_STOP=1 -c "INSERT INTO public.t_results(name, ok) SELECT 'the destructive full undo refuses to run once records exist -> ' || (SELECT count(*) FROM public.offer_history) || ' history entries kept', $G AND (SELECT count(*) FROM public.offer_history) > 0"
if [ -f rollback.sql ]; then PGOPTIONS='-c pullbid.rehearsal=on' $P -v ON_ERROR_STOP=1 -f rollback.sql >/dev/null; [ -f scenarios-rollback.sql ] && $M -f scenarios-rollback.sql >/dev/null; fi
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results ${ONLY:+where not ok} order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
[ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ]
