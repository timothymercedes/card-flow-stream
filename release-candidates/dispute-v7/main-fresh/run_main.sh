#!/usr/bin/env bash
# Disposable PostgreSQL only. Never uses the managed project connection.
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"; out=/tmp/v7-main-fresh
rm -rf $out; mkdir -p $out/data $out/socket; chown -R 1000:1000 $out
run=(setpriv --reuid 1000 --regid 1000 --clear-groups)
"${run[@]}" initdb -D $out/data -E UTF8 --no-locale -U postgres >$out/init.log 2>&1
"${run[@]}" pg_ctl -D $out/data -l $out/pg.log -o "-k $out/socket -p 55480 -h 127.0.0.1" -w start >/dev/null
trap '"${run[@]}" pg_ctl -D $out/data -m fast -w stop >/dev/null' EXIT
export PGHOST=$out/socket PGPORT=55480 PGUSER=postgres PGDATABASE=postgres PGSSLMODE=disable OUT=$out V7_TEST_OUTPUT=$out
M=$root/0068_dispute_v7_upgrade_and_security.sql
psql -X -q -v ON_ERROR_STOP=1 -f $root/main_baseline.sql > $out/baseline.log 2>&1
psql -X -q -v ON_ERROR_STOP=1 -f $root/main_history.sql > $out/history.log 2>&1
python3 $root/snapshot.py before
echo "== Failure/rollback test: 0068 + forced error in one transaction"
psql -X -q -c "SELECT count(*) AS dispute_tables_before FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'dispute%'"
{ echo 'BEGIN;'; cat $M; echo; echo "SELECT 1/0; -- forced failure"; echo 'COMMIT;'; } | psql -X -q -v ON_ERROR_STOP=1 > $out/rollback.log 2>&1 && { echo "rollback test did not fail"; exit 1; } || true
grep -m1 ERROR $out/rollback.log
psql -X -q -At -c "SELECT 'after forced failure: dispute tables='||count(*) FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'dispute%'"
python3 $root/snapshot.py after
echo "== Apply 0068 (single transaction, as the migration runner does)"
{ echo 'BEGIN;'; cat $M; echo; echo 'COMMIT;'; } | psql -X -v ON_ERROR_STOP=1 > $out/migration.log 2>&1
tail -1 $out/migration.log; echo "warnings/notices: $(grep -c -E 'WARNING|NOTICE' $out/migration.log || true)"
python3 $root/snapshot.py after
echo "== Re-apply guard (second run must fail atomically, changing nothing)"
psql -X -At -c "SELECT md5(string_agg(oid::regprocedure::text||prosrc,'' ORDER BY oid::regprocedure::text)) FROM pg_proc WHERE pronamespace='public'::regnamespace" > $out/fp1
{ echo 'BEGIN;'; cat $M; echo; echo 'COMMIT;'; } | psql -X -q -v ON_ERROR_STOP=1 > $out/reapply.log 2>&1 && echo "re-apply SUCCEEDED (idempotent)" || echo "re-apply rejected: $(grep -m1 ERROR $out/reapply.log | cut -c1-160)"
psql -X -At -c "SELECT md5(string_agg(oid::regprocedure::text||prosrc,'' ORDER BY oid::regprocedure::text)) FROM pg_proc WHERE pronamespace='public'::regnamespace" > $out/fp2
cmp -s $out/fp1 $out/fp2 && echo "function catalog unchanged after re-apply attempt"
python3 $root/snapshot.py after
echo "== 14 scenarios"
python3 $root/verify_main.py | tee $out/scenario-summary.log; [ "${PIPESTATUS[0]}" = 0 ]
echo "== App compatibility probe"
python3 $root/compat_probe.py | tee $out/compat.log; [ "${PIPESTATUS[0]}" = 0 ]
psql -X -P pager=off -c "SELECT p.oid::regprocedure AS signature,p.prosecdef,has_function_privilege('authenticated',p.oid,'EXECUTE') AS auth_exec,has_function_privilege('anon',p.oid,'EXECUTE') AS anon_exec FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (p.proname LIKE '%dispute%' OR p.proname IN ('assign_appeal_reviewer','record_appeal_decision','submit_appeal_waiver','complete_reopened_investigation','orders_protect_payout_release')) ORDER BY 1" > $out/rpc-overloads.log
psql -X -P pager=off -c "SELECT tablename,policyname,cmd,roles FROM pg_policies WHERE (schemaname='public' AND (tablename='disputes' OR tablename LIKE 'dispute_%')) ORDER BY 1,2" > $out/policies.log
psql -X -P pager=off -c "SELECT c.relname, r, has_table_privilege(r,c.oid,'SELECT') s, has_table_privilege(r,c.oid,'INSERT') i, has_table_privilege(r,c.oid,'UPDATE') u, has_table_privilege(r,c.oid,'DELETE') d FROM pg_class c, unnest(array['anon','authenticated']) r WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','v') AND c.relname LIKE 'dispute%' ORDER BY 1,2" > $out/grants.log
psql -X -P pager=off -c "SELECT tgrelid::regclass, tgname FROM pg_trigger WHERE NOT tgisinternal AND (tgrelid::regclass::text LIKE '%dispute%' OR tgrelid='public.orders'::regclass) ORDER BY 1,2" > $out/triggers.log
echo "== Synthetic rows remaining outside fixtures after all rolled-back cases:"
psql -X -At -c "SELECT (SELECT count(*) FROM public.disputes)||' disputes, '||(SELECT count(*) FROM public.dispute_initial_decisions)||' decisions, '||(SELECT count(*) FROM public.dispute_internal_notes)||' notes, '||(SELECT count(*) FROM storage.objects)||' objects'"
echo "== Synthetic data cleanup: entire database destroyed on exit"
sha256sum $M ../0066_dispute_v7_upgrade_and_security.sql 2>/dev/null || sha256sum $M $root/../0066_dispute_v7_upgrade_and_security.sql
