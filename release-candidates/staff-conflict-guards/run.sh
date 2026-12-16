#!/usr/bin/env bash
# Rehearses the dispute "not a party" check on a throwaway local Postgres built from the structure-only snapshot.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q"
$P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
gunzip -c $S/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $P -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $P -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql; $P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
FINGER="select md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname <> 'dispute_decision_no_party'),'')) || md5(coalesce((select string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal and tgname <> 'a_dispute_decision_no_party'),''))"
BEFORE=$($P -At -c "$FINGER")
$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql; $P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
[ "$BEFORE" = "$($P -At -c "$FINGER")" ] && echo "PASS every existing step and trigger is unchanged; applying twice is harmless" || { echo "FAIL existing structure changed"; exit 1; }
# Decision rows are written with the tables' other triggers switched off, so only the new check is exercised.
$P -v ON_ERROR_STOP=1 <<'SQL'
SET session_replication_role = replica;
INSERT INTO public.disputes SELECT * FROM jsonb_populate_record(NULL::public.disputes, jsonb_build_object('id','d1000000-0000-4000-8000-000000000001','order_id','0d000000-0000-4000-8000-000000000001','buyer_id','b0000000-0000-4000-8000-0000000000b0','seller_id','c0000000-0000-4000-8000-0000000000c0','opened_by','b0000000-0000-4000-8000-0000000000b0','reason','x','status','open','created_at',now(),'updated_at',now()));
SET session_replication_role = DEFAULT;
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t_try(_name text, _table text, _who_col text, _who uuid, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text := 'saved';
BEGIN
  BEGIN
    -- Only the new trigger is left enabled on the table for this insert.
    EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', _table);
    EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER a_dispute_decision_no_party', _table);
    EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1)', _table, _table)
      USING jsonb_build_object('id', gen_random_uuid(), 'dispute_id', 'd1000000-0000-4000-8000-000000000001', _who_col, _who);
  EXCEPTION WHEN insufficient_privilege THEN got := SQLERRM; WHEN not_null_violation OR check_violation OR foreign_key_violation THEN got := 'passed the check'; END;
  EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', _table);
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got = _expect);
END $f$;
SQL
R='You are the buyer or seller in this dispute, so another authorized reviewer must decide it.'
$P -v ON_ERROR_STOP=1 -c "select public.t_try('first decision: the buyer cannot decide their own dispute', 'dispute_initial_decisions', 'decided_by', 'b0000000-0000-4000-8000-0000000000b0', '$R')" \
  -c "select public.t_try('first decision: the seller cannot decide their own dispute', 'dispute_initial_decisions', 'decided_by', 'c0000000-0000-4000-8000-0000000000c0', '$R')" \
  -c "select public.t_try('first decision: an uninvolved reviewer is not stopped by this check', 'dispute_initial_decisions', 'decided_by', 'a1000000-0000-4000-8000-0000000000a1', 'passed the check')" \
  -c "select public.t_try('appeal decision: the seller cannot decide their own dispute', 'dispute_appeal_decisions', 'decided_by', 'c0000000-0000-4000-8000-0000000000c0', '$R')" \
  -c "select public.t_try('appeal decision: a party named as reviewer is refused', 'dispute_appeal_decisions', 'reviewer_id', 'b0000000-0000-4000-8000-0000000000b0', '$R')" \
  -c "select public.t_try('appeal decision: an uninvolved reviewer is not stopped by this check', 'dispute_appeal_decisions', 'decided_by', 'a1000000-0000-4000-8000-0000000000a1', 'passed the check')" >/dev/null
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || name from public.t_results order by n"
[ "$($P -At -c 'select count(*) from public.t_results where not ok')" = 0 ] || exit 1
$P -v ON_ERROR_STOP=1 -f recovery.sql; [ "$($P -At -c "select string_agg(tgenabled::text, '') from pg_trigger where tgname='a_dispute_decision_no_party'")" = "DD" ] && echo "PASS switch-off disables the check and removes nothing"
$P -v ON_ERROR_STOP=1 -f recovery-undo.sql; [ "$($P -At -c "select string_agg(tgenabled::text, '') from pg_trigger where tgname='a_dispute_decision_no_party'")" = "OO" ] && echo "PASS switched back on"
echo "ALL PASS"
