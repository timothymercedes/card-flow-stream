-- AFTER ROLLBACK: back to today's behaviour.
SELECT public.t('ROLLBACK members read whole orders again', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT count(*)::text FROM (SELECT * FROM public.orders) q$q$, '12');
SELECT public.t('ROLLBACK the address lookup is gone', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT count(*)::text FROM public.order_addresses(ARRAY['00000000-0000-0000-0000-000000000103']::uuid[])$q$, 'ERROR:%does not exist%');
SELECT public.t('ROLLBACK no column-level permissions are left behind', 'service_role', NULL, $q$SELECT count(*)::text FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attacl IS NOT NULL$q$, '0');
