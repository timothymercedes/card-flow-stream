#!/usr/bin/env bash
# Scheduled-job run history candidate on a throwaway local Postgres. Never touches a real database.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL || true
cd "$(dirname "$0")/../.."; RC=release-candidates/scheduled-job-monitoring
D=$(mktemp -d); [ "$(id -u)" = 0 ] && chown 1000:1000 "$D"
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
trap 'as_pg pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
as_pg initdb -D "$D/data" -U postgres -A trust >/dev/null
as_pg pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
P=0; F=0; ok(){ if [ "$2" = "$3" ]; then echo "PASS  $1"; P=$((P+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; F=$((F+1)); fi; }
q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ select exists(select 1 from user_roles where user_id=_user_id and role=_role) $$;
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-000000000001','owner'),('00000000-0000-4000-8000-000000000002','admin'),('00000000-0000-4000-8000-000000000003','moderator');
SQL
before=$(q -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
q -f $RC/migration.sql && ok "migration applies" 0 0 || ok "migration applies" 0 1
q -f $RC/migration.sql >/dev/null 2>&1; ok "second apply is refused" 3 $?
as(){ # as <role> <uid|-> <sql>
  psql -h "$D" -U postgres -d postgres -X -At -q 2>&1 <<SQL
BEGIN; SET LOCAL ROLE $1; SELECT set_config('request.jwt.claims','{"sub":"${2/-/}"}',true);
$3
COMMIT;
SQL
}
INS="INSERT INTO public.scheduled_job_runs(job,started_at,finished_at,duration_ms,http_status,ok,summary) VALUES"
ok "server credential records a run" 0 "$(as service_role - "$INS ('expire-offers', now(), now(), 120, 200, true, '{\"ok\":true}');" | grep -c ERROR)"
as service_role - "$INS ('bazaar-cj-scan', now() - interval '3 minutes', now() - interval '2 minutes', 41000, 200, true, 'x'), ('bazaar-cj-scan', now() - interval '1 minute', now(), 300, 500, false, 'y');" >/dev/null
ok "signed-in member cannot record a run" 1 "$(as authenticated 00000000-0000-4000-8000-000000000009 "$INS ('expire-offers', now(), now(), 1, 200, true, '');" | grep -c 'permission denied')"
ok "signed-out visitor cannot read" 1 "$(as anon - "SELECT count(*) FROM public.scheduled_job_runs;" | grep -c 'permission denied')"
ok "ordinary member reads nothing" 0 "$(as authenticated 00000000-0000-4000-8000-000000000009 "SELECT count(*) FROM public.scheduled_job_runs;" | tail -1)"
ok "moderator reads nothing" 0 "$(as authenticated 00000000-0000-4000-8000-000000000003 "SELECT count(*) FROM public.scheduled_job_runs;" | tail -1)"
ok "owner reads the history" 3 "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT count(*) FROM public.scheduled_job_runs;" | tail -1)"
ok "admin reads the history" 3 "$(as authenticated 00000000-0000-4000-8000-000000000002 "SELECT count(*) FROM public.scheduled_job_runs;" | tail -1)"
ok "owner cannot change history" 1 "$(as authenticated 00000000-0000-4000-8000-000000000001 "UPDATE public.scheduled_job_runs SET ok=true;" | grep -c 'permission denied')"
ok "owner cannot delete history" 1 "$(as authenticated 00000000-0000-4000-8000-000000000001 "DELETE FROM public.scheduled_job_runs;" | grep -c 'permission denied')"
ok "summary view: scan shows 2 runs, 1 failure, 1 over five seconds, newest run failed" "2|1|1|false" "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT runs_24h||'|'||failures_24h||'|'||over_5s_24h||'|'||last_run_ok FROM public.scheduled_job_last_runs WHERE job='bazaar-cj-scan';" | tail -1)"
ok "summary view hides everything from a member" 0 "$(as authenticated 00000000-0000-4000-8000-000000000009 "SELECT count(*) FROM public.scheduled_job_last_runs;" | tail -1)"
ok "bad job name refused" 1 "$(as service_role - "$INS ('Bad Name;', now(), now(), 1, 200, true, '');" | grep -c 'violates check')"
ok "oversized summary refused" 1 "$(as service_role - "$INS ('expire-offers', now(), now(), 1, 200, true, repeat('x',601));" | grep -c 'violates check')"
q -c "SET session_replication_role=replica; UPDATE public.scheduled_job_runs SET started_at = now() - interval '31 days' WHERE job='expire-offers'"
ok "30-day cleanup removes only old rows" "1|2" "$(as service_role - "SELECT public.purge_scheduled_job_runs();" | tail -1)|$(q -c "select count(*) from public.scheduled_job_runs")"
ok "member cannot run the cleanup" 1 "$(as authenticated 00000000-0000-4000-8000-000000000009 "SELECT public.purge_scheduled_job_runs();" | grep -c 'permission denied')"

# --- open/close rows: cut-off runs, overlaps, repeated calls ---
O="INSERT INTO public.scheduled_job_runs(job,started_at) VALUES"
as service_role - "$O ('bazaar-shopify-sync', now() - interval '20 minutes');" >/dev/null
ok "a run that never finished is counted as cut off" "1|0" "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT cut_off_24h||'|'||overlaps_24h FROM public.scheduled_job_last_runs WHERE job='bazaar-shopify-sync';" | tail -1)"
as service_role - "$O ('show-reminders', now() - interval '90 seconds');" >/dev/null
as service_role - "$O ('show-reminders', now() - interval '80 seconds');" >/dev/null
ok "a run started while another is still open is marked overlapping by the database" "1|1" "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT overlaps_24h||'|'||(SELECT count(*) FROM public.scheduled_job_runs WHERE job='show-reminders' AND overlapped) FROM public.scheduled_job_last_runs WHERE job='show-reminders';" | tail -1)"
ok "a still-running job is not yet reported as cut off" 0 "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT cut_off_24h FROM public.scheduled_job_last_runs WHERE job='show-reminders';" | tail -1)"
ok "the server cannot claim 'no overlap' itself" 1 "$(as service_role - "UPDATE public.scheduled_job_runs SET overlapped=false WHERE job='show-reminders' AND overlapped;" | grep -c 'keeps its job')"
ok "closing a run records its result" 0 "$(as service_role - "UPDATE public.scheduled_job_runs SET finished_at=now(), duration_ms=80000, http_status=200, ok=true WHERE job='show-reminders' AND finished_at IS NULL;" | grep -c ERROR)"
ok "a finished run cannot be rewritten" 1 "$(as service_role - "UPDATE public.scheduled_job_runs SET ok=false WHERE job='show-reminders';" | grep -c 'cannot be changed')"
ok "a half-closed run is refused" 1 "$(as service_role - "UPDATE public.scheduled_job_runs SET finished_at=now() WHERE job='bazaar-shopify-sync';" | grep -c 'violates check')"
q -c "SET session_replication_role=replica; INSERT INTO public.scheduled_job_runs(job,started_at,finished_at,duration_ms,http_status,ok) VALUES ('fraud-sweep', date_trunc('minute', now()) - interval '10 minutes', date_trunc('minute', now()) - interval '599 seconds', 900, 200, true), ('fraud-sweep', date_trunc('minute', now()) - interval '590 seconds', date_trunc('minute', now()) - interval '589 seconds', 800, 200, true)"
ok "two calls of one job in the same scheduled minute are reported as a repeat" 1 "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT repeated_minutes_24h FROM public.scheduled_job_last_runs WHERE job='fraud-sweep';" | tail -1)"
ok "longest run of the day is kept" 80000 "$(as authenticated 00000000-0000-4000-8000-000000000001 "SELECT max_duration_ms_24h FROM public.scheduled_job_last_runs WHERE job='show-reminders';" | tail -1)"
q -f $RC/rollback.sql; q -f $RC/rollback.sql
ok "rollback (run twice) leaves the database exactly as before" "$before" "$(q -c "select count(*) from pg_class where relnamespace='public'::regnamespace")"
q -f $RC/migration.sql && ok "re-applies after rollback" 0 0
echo; echo "scheduled-job monitoring: $P passed, $F failed"; [ "$F" = 0 ]
