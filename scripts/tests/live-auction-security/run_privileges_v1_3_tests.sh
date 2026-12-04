#!/usr/bin/env bash
# v1.3 privileges addendum on a throwaway local Postgres. Never connects to the shared database.
# As root: setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash scripts/tests/live-auction-security/run_privileges_v1_3_tests.sh
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../../.."
SF=release-candidates/live-auction-security/settlement-fixes
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.live_streams(id int primary key, seller_id int);
CREATE TABLE public.live_bids(id int primary key, stream_id int, bidder int);
-- today's shared-database grants (read-only check Dec 4 2026)
GRANT SELECT, DELETE, TRUNCATE ON public.live_streams TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.live_streams TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.live_bids TO anon, authenticated;
GRANT ALL ON public.live_streams, public.live_bids TO service_role;
INSERT INTO live_streams VALUES (1,1); INSERT INTO live_bids VALUES (1,1,2);
CREATE FUNCTION t(label text, ok boolean) RETURNS text LANGUAGE sql AS $$ select case when ok then 'PASS: ' else 'FAIL: ' end || label $$;
CREATE FUNCTION denied(_role text, _sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql; EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN true; END;
  RESET ROLE; RETURN false;
END $$;
SQL
echo "== BEFORE (today's gap) =="
q -c "select t('B1 today a signed-out caller holds TRUNCATE on shows', has_table_privilege('anon','public.live_streams','TRUNCATE'))" \
  -c "select t('B2 today a signed-in caller holds TRUNCATE on bids', has_table_privilege('authenticated','public.live_bids','TRUNCATE'))"
echo "== apply v1.3 =="; q -f $SF/settlement_fixes_v1_3_privileges.sql
checks(){
q -c "begin; select t('1 signed-out caller cannot empty the shows table', denied('anon','TRUNCATE public.live_streams')); rollback" \
  -c "begin; select t('2 signed-in caller cannot empty the shows table', denied('authenticated','TRUNCATE public.live_streams')); rollback" \
  -c "begin; select t('3 signed-out caller cannot empty the bids table', denied('anon','TRUNCATE public.live_bids')); rollback" \
  -c "begin; select t('4 signed-in caller cannot empty the bids table', denied('authenticated','TRUNCATE public.live_bids')); rollback" \
  -c "begin; select t('5 signed-out caller cannot delete a show', denied('anon','DELETE FROM public.live_streams')); rollback" \
  -c "begin; select t('6 signed-out caller cannot insert a bid', denied('anon','INSERT INTO public.live_bids VALUES (9,1,9)')); rollback" \
  -c "begin; select t('7 signed-out caller cannot change a bid', denied('anon','UPDATE public.live_bids SET bidder=9')); rollback" \
  -c "begin; select t('8 signed-out caller cannot delete a bid', denied('anon','DELETE FROM public.live_bids')); rollback" \
  -c "select t('9 signed-out and signed-in callers can still read shows and bids', has_table_privilege('anon','public.live_streams','SELECT') and has_table_privilege('authenticated','public.live_bids','SELECT') and has_table_privilege('anon','public.live_bids','SELECT'))" \
  -c "select t('10 signed-in seller privileges are unchanged (insert, update, delete on shows; row rules still decide)', has_table_privilege('authenticated','public.live_streams','INSERT') and has_table_privilege('authenticated','public.live_streams','UPDATE') and has_table_privilege('authenticated','public.live_streams','DELETE'))" \
  -c "select t('11 the server credential keeps full access', has_table_privilege('service_role','public.live_streams','TRUNCATE') and has_table_privilege('service_role','public.live_bids','DELETE'))" \
  -c "select t('12 no row was changed', (select count(*) from live_streams)=1 and (select count(*) from live_bids)=1)"
}
checks
echo "== apply again (repeatable) =="; q -f $SF/settlement_fixes_v1_3_privileges.sql; checks | grep -c PASS | sed 's/^/checks re-passed: /'
echo "== rollback =="; q -f $SF/settlement_fixes_v1_3_privileges_rollback.sql
q -c "select t('R1 rollback restores exactly today''s grants', has_table_privilege('anon','public.live_streams','TRUNCATE') and has_table_privilege('authenticated','public.live_bids','TRUNCATE') and has_table_privilege('anon','public.live_streams','DELETE') and has_table_privilege('anon','public.live_bids','INSERT') and not has_table_privilege('anon','public.live_streams','INSERT'))"
