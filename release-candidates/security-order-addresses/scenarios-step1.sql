-- AFTER STEP 1 (function added only): nothing existing changes.
SELECT public.t('STEP1 the currently published screens still read whole orders', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT count(*)::text FROM (SELECT * FROM public.orders) q$q$, '13');
SELECT public.t('STEP1 the new address lookup already answers the buyer', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT count(*)::text FROM public.order_addresses((SELECT array_agg(id) FROM public.orders))$q$, '14');
