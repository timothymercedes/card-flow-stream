#!/usr/bin/env bash
# Rehearses step 5 (activity status) on top of steps 1-4 and their scenarios, on a throwaway local Postgres built from the
# structure-only snapshot of the live database (no live rows). The shared database is never contacted: all managed
# connection settings are removed and the server listens on a socket only.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../staff-timesheets" "$HERE/../staff-timesheets-v2" "$HERE/../staff-timesheets-v3" "$HERE/../staff-timesheets-v4-idle" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; S=../security-order-addresses; V1=../staff-timesheets; V2=../staff-timesheets-v2; V3=../staff-timesheets-v3; V4=../staff-timesheets-v4-idle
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
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END \$f\$;"
# Everything in the database except the objects step 4 adds or replaces ($1), so "nothing else changed" can be shown.
fp() { echo "select md5(string_agg(x, '|' order by x)) from (select 'p:' || schemaname || tablename || policyname || coalesce(qual,'') || coalesce(with_check,'') x from pg_policies union all select 'f:' || p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname !~ '^($1|t|tc|ta|tp|t_admin|c)\$' union all select 'c:' || table_name || column_name || data_type from information_schema.columns where table_schema = 'public' and table_name !~ '^($2|t_results)\$' union all select 'g:' || table_name || grantee || privilege_type from information_schema.table_privileges where table_schema = 'public' and table_name !~ '^($2|t_results)\$' union all select 't:' || tgrelid::regclass::text || tgname from pg_trigger where not tgisinternal and tgname !~ '^($3)\$') q"; }
# Every row of the existing timekeeping records, so "no recorded time changed" can be shown.
ROWS="select md5(coalesce(string_agg(x, '|' order by x), '')) from (select 'a' || t::text x from public.staff_time_policy_acks t union all select 's' || t::text from public.staff_shifts t union all select 'b' || t::text from public.staff_shift_breaks t union all select 'm' || t::text from public.staff_shift_activity t union all select 'c' || t::text from public.staff_time_corrections t union all select 'r' || t::text from public.staff_time_reviewers t) q"
NEWF='staff_time_idle_guard|staff_time_idle_threshold|staff_time_idle_stale|staff_time_idle_close|staff_idle_begin|staff_idle_confirm|staff_idle_end|owner_time_set_idle_threshold|staff_time_policy_version|staff_clock_out|staff_break_start|staff_time_shift_json|staff_time_status'
NEWT='staff_time_idle_settings|staff_shift_idle_periods'; NEWG='staff_time_idle_guard_row|staff_time_idle_guard_truncate'
$P -v ON_ERROR_STOP=1 -f $V1/setup.sql -f $V1/schema.sql -f $V2/schema.sql
$P -v ON_ERROR_STOP=1 -c "DO \$d\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert(); END IF; END \$d\$"
$P -v ON_ERROR_STOP=1 -f $V3/schema.sql -f $V1/seed.sql
$P -v ON_ERROR_STOP=1 -c "INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-00000000000f', 'f@test.invalid') ON CONFLICT DO NOTHING; INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING"
# The rehearsal's own superuser hand, with every guard still switched on (unlike ta, which switches them off).
$P -v ON_ERROR_STOP=1 -c "CREATE FUNCTION public.tp(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS \$f\$
DECLARE got text; BEGIN BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END; INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect); END \$f\$;"
# Steps 1-3 as they run today, leaving real-looking shifts, breaks, corrections and acknowledgments behind.
$M -f $V1/scenarios.sql >/dev/null
sed "s/WITH u AS (INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-00000000000f', 'f@test.invalid')), r AS/WITH r AS/" $V2/scenarios.sql > "$D/s2.sql"
$M -f "$D/s2.sql" >/dev/null
EARLIER=$($P -At -c "select count(*) || ' earlier checks, ' || count(*) filter (where not ok) || ' failed' from public.t_results")
$P -c "insert into public.t_results(name, ok) select 'steps 1-3 still pass before step 4 is added -> $EARLIER', count(*) filter (where not ok) = 0 from public.t_results"
# The five functions step 4 replaces are, in this rehearsal, byte-for-byte the ones on the live site (hashes read from the live database on Dec 7 2026).
LIVE="staff_break_start=3e85ab2855d6f6434333f292e8b6b10e staff_clock_out=9e244ee96b5766489b54655f2e57a180 staff_time_policy_version=c89dcb00eeb8e5ba658bbb3dd05ff6c4 staff_time_shift_json=ce92966864c273f2bae0f8c5915d52e3 staff_time_status=01e42514f07692d86d49efca43ac4c69"
for pair in $LIVE; do f=${pair%%=*}; h=${pair##*=}; got=$($P -At -c "select md5(pg_get_functiondef(oid)) from pg_proc where proname = '$f' and pronamespace = 'public'::regnamespace")
  $P -c "insert into public.t_results(name, ok) values ('the rehearsal''s $f is identical to the live one -> $got', '$got' = '$h')"; done
# Step 4 as prepared, with its own scenarios, so step 5 is proven on top of a working step 4.
$P -v ON_ERROR_STOP=1 -f $V4/schema.sql
$M -f $V4/scenarios.sql >/dev/null
EARLIER=$($P -At -c "select count(*) || ' checks, ' || count(*) filter (where not ok) || ' failed' from public.t_results")
$P -c "insert into public.t_results(name, ok) select 'steps 1-4 pass before step 5 is added -> $EARLIER', count(*) filter (where not ok) = 0 from public.t_results"
NEWF='staff_time_activity_guard|staff_time_activity_config|staff_time_offline_after|staff_time_last_heard|staff_time_live|staff_presence_beat|staff_inactivity_begin|staff_idle_request_review|owner_idle_review_decide|owner_idle_reviews|owner_time_live_status|owner_time_set_activity_settings|staff_time_policy_version|staff_time_idle_threshold|staff_time_shift_json|staff_time_status|owner_time_set_idle_threshold'
NEWT='staff_time_activity_settings|staff_time_presence|staff_idle_reviews'; NEWG='staff_time_activity_guard_row|staff_time_activity_guard_truncate'
ROWS="select q.md5 || w.md5 from (select md5(coalesce(string_agg(x, '|' order by x), '')) from (select 'a' || t::text x from public.staff_time_policy_acks t union all select 's' || t::text from public.staff_shifts t union all select 'b' || t::text from public.staff_shift_breaks t union all select 'm' || t::text from public.staff_shift_activity t union all select 'c' || t::text from public.staff_time_corrections t union all select 'r' || t::text from public.staff_time_reviewers t union all select 'i' || t::text from public.staff_time_idle_settings t) z) q, (select md5(coalesce(string_agg(p::text, '|' order by p.id), '')) from public.staff_shift_idle_periods p) w"
CONS="select md5(string_agg(conname || pg_get_constraintdef(oid), '|' order by conname)) from pg_constraint where conrelid = 'public.staff_shift_idle_periods'::regclass"
BEFORE=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWG")"); FULL_BEFORE=$($P -At -c "$(fp none none none)"); ROWS_BEFORE=$($P -At -c "$ROWS"); CONS_BEFORE=$($P -At -c "$CONS")
$P -v ON_ERROR_STOP=1 -f schema.sql
AFTER=$($P -At -c "$(fp "$NEWF" "$NEWT" "$NEWG")"); ROWS_AFTER=$($P -At -c "$ROWS")
$P -c "insert into public.t_results(name, ok) values ('apart from the three new tables, twelve new functions and five replaced ones, nothing else in the database changed -> $BEFORE / $AFTER', '$BEFORE' = '$AFTER' and length('$BEFORE') = 32)"
$P -c "insert into public.t_results(name, ok) values ('every existing shift, break, correction, acknowledgment, setting and idle record is unchanged -> $ROWS_BEFORE / $ROWS_AFTER', '$ROWS_BEFORE' = '$ROWS_AFTER')"
$P -c "insert into public.t_results(name, ok) select 'applying creates no presence, disconnection record or explanation -> ' || (select count(*) from public.staff_time_presence) + (select count(*) from public.staff_idle_reviews) + (select count(*) from public.staff_shift_idle_periods where kind = 'disconnected'), (select count(*) from public.staff_time_presence) + (select count(*) from public.staff_idle_reviews) + (select count(*) from public.staff_shift_idle_periods where kind = 'disconnected') = 0"
# Before anything is recorded, a rollback returns the database exactly to step 4; then step 5 applies again.
$P -v ON_ERROR_STOP=1 -f rollback.sql
ROLLED=$($P -At -c "$(fp none none none)"); CONS_ROLLED=$($P -At -c "$CONS")
$P -c "insert into public.t_results(name, ok) values ('rollback returns the database exactly to step 4 -> $FULL_BEFORE / $ROLLED', '$FULL_BEFORE' = '$ROLLED')"
$P -c "insert into public.t_results(name, ok) values ('and the idle table''s value lists are as step 4 left them -> $CONS_BEFORE / $CONS_ROLLED', '$CONS_BEFORE' = '$CONS_ROLLED')"
$P -v ON_ERROR_STOP=1 -f schema.sql
$P -c "insert into public.t_results(name, ok) values ('step 5 applies cleanly again after a rollback', true)"
$M -f scenarios.sql >/dev/null
# Production switch-off keeps every record and closes the entry points; undoing it reopens them.
KEPT=$($P -At -c "select (select count(*) from public.staff_shift_idle_periods) || '/' || (select count(*) from public.staff_idle_reviews) || '/' || (select count(*) from public.staff_time_activity_settings)")
$P -v ON_ERROR_STOP=1 -f recovery.sql
$M -f scenarios-recovery.sql >/dev/null
$P -c "insert into public.t_results(name, ok) select 'the switch-off kept every record, explanation and setting -> ' || (select count(*) from public.staff_shift_idle_periods) || '/' || (select count(*) from public.staff_idle_reviews) || '/' || (select count(*) from public.staff_time_activity_settings) || ' of $KEPT', (select count(*) from public.staff_shift_idle_periods) || '/' || (select count(*) from public.staff_idle_reviews) || '/' || (select count(*) from public.staff_time_activity_settings) = '$KEPT'"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql
$P -c "select public.tc('after undoing the switch-off the activity report works again', public.c('00000000-0000-0000-0000-000000000010'), 'SELECT (staff_presence_beat(s1(), true) ? ''recorded'')::text', 'true')" >/dev/null
# A rollback after records exist keeps them.
$P -v ON_ERROR_STOP=1 -f rollback.sql 2>/dev/null
$P -c "insert into public.t_results(name, ok) select 'a rollback after use keeps every record, explanation and setting -> ' || (select count(*) from public.staff_shift_idle_periods) || '/' || (select count(*) from public.staff_idle_reviews) || '/' || (select count(*) from public.staff_time_activity_settings), (select count(*) from public.staff_shift_idle_periods) || '/' || (select count(*) from public.staff_idle_reviews) || '/' || (select count(*) from public.staff_time_activity_settings) = '$KEPT'"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n" | { if [ "${SHOW_ALL:-}" = "1" ]; then cat; else grep -v "^PASS" || true; fi; }
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
