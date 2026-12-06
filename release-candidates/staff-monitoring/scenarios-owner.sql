-- Even the database table owner hits the append-only trigger (only disabling triggers, a schema-level act, gets past it).
DO $$
DECLARE tb text; got text;
BEGIN
  FOREACH tb IN ARRAY ARRAY['staff_monitoring_sessions','staff_activity_heartbeats','staff_administrative_audit'] LOOP
    FOR got IN SELECT unnest(ARRAY[format('UPDATE public.%I SET staff_id=staff_id', tb), format('DELETE FROM public.%I', tb), format('TRUNCATE public.%I CASCADE', tb)]) LOOP
      BEGIN EXECUTE got; INSERT INTO public.t_results(name, ok) VALUES ('table owner: ' || got || ' -> allowed', false);
      EXCEPTION WHEN OTHERS THEN INSERT INTO public.t_results(name, ok) VALUES ('table owner: ' || got || ' -> ' || SQLERRM, SQLERRM = 'Staff monitoring history is append-only'); END;
    END LOOP;
  END LOOP;
END $$;
INSERT INTO public.t_results(name, ok) SELECT 'every monitoring table has row security on and no browser write grant -> ' || count(*), count(*) = 3
FROM pg_class c WHERE c.relname IN ('staff_monitoring_sessions','staff_activity_heartbeats','staff_administrative_audit') AND c.relrowsecurity
 AND NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants g WHERE g.table_name = c.relname AND ((g.grantee IN ('anon','PUBLIC')) OR (g.grantee = 'authenticated' AND g.privilege_type <> 'SELECT') OR (g.grantee = 'service_role' AND g.privilege_type NOT IN ('SELECT','INSERT'))));
INSERT INTO public.t_results(name, ok) SELECT 'history rows unchanged after every attempt -> ' || s || '/' || h || '/' || a, s = 4 AND h = 12 AND a = 1
FROM (SELECT (SELECT count(*) FROM public.staff_monitoring_sessions) s, (SELECT count(*) FROM public.staff_activity_heartbeats) h, (SELECT count(*) FROM public.staff_administrative_audit) a) x;
-- An owner account that is suspended loses access immediately (the live has_role rule), then regains it when lifted.
INSERT INTO public.user_suspensions(id, user_id, username, reason, by_admin_id) VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','owner','rehearsal','00000000-0000-0000-0000-00000000000a');
SELECT public.t('suspended owner account sees nothing', 'authenticated', '00000000-0000-0000-0000-00000000000a', $q$SELECT count(*)::text FROM public.staff_activity_heartbeats$q$, '0');
UPDATE public.user_suspensions SET active = false WHERE id = '30000000-0000-0000-0000-000000000001';
SELECT public.t('owner access returns when the suspension is lifted', 'authenticated', '00000000-0000-0000-0000-00000000000a', $q$SELECT count(*)::text FROM public.staff_activity_heartbeats$q$, '12');
SELECT public.t('only one owner account can exist', 'service_role', NULL, $q$INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-000000000009','owner')$q$, 'ERROR: duplicate key%user_roles_one_owner%');
\ir rollback.sql
INSERT INTO public.t_results(name, ok) SELECT 'rollback removes every added table and function -> ' || count(*), count(*) = 0
FROM (SELECT relname FROM pg_class WHERE relname LIKE 'staff_monitoring%' OR relname LIKE 'staff_activity%' OR relname LIKE 'staff_administrative%' UNION ALL SELECT proname FROM pg_proc WHERE proname IN ('owner_staff_time_summary','staff_monitoring_et_bounds','staff_monitoring_immutable','staff_monitoring_server_time')) x;
