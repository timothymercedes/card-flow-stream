SELECT public.t('after rollback: certificate permissions are as before', 'postgres', NULL, $q$SELECT has_table_privilege('authenticated','public.graded_cards','INSERT')::text||has_table_privilege('anon','public.graded_cards','UPDATE')::text||(SELECT count(*) FROM pg_policies WHERE tablename='graded_cards')$q$, 'truetrue4');
SELECT n, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, name FROM public.t_results ORDER BY n;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed FROM public.t_results \gset
\if :failed
  \echo FAILED :failed
  \quit 1
\endif
\echo ALL :passed CHECKS PASSED
