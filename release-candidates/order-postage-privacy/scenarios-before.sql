-- BEFORE the change: the leak, with non-empty values.
SELECT public.t('BEFORE: buyer reads the label cost of their own order', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT label_cost_cents::text FROM public.orders WHERE id='00000000-0000-0000-0000-000000000103'$q$, '512');
SELECT public.t('BEFORE: buyer reads the shipping margin of their own order', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT shipping_margin_cents::text FROM public.orders WHERE id='00000000-0000-0000-0000-000000000103'$q$, '288');
