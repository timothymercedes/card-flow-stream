-- Address protection switched OFF by the Owner.
SELECT public.t('SWITCH OFF: buyer still cannot read the label cost', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT label_cost_cents::text FROM public.orders WHERE id='00000000-0000-0000-0000-000000000103'$q$, 'ERROR: permission denied%');
SELECT public.t('SWITCH OFF: seller still cannot read the shipping margin', 'authenticated', '00000000-0000-0000-0000-000000000005', $q$SELECT shipping_margin_cents::text FROM public.orders WHERE id='00000000-0000-0000-0000-000000000103'$q$, 'ERROR: permission denied%');
SELECT public.t('SWITCH OFF: the address is readable straight from orders again, which is what off means', 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT ship_address FROM public.orders WHERE id='00000000-0000-0000-0000-000000000103'$q$, '3 Test Street');
SELECT public.t('SWITCH OFF: the switch reports off', 'service_role', NULL, $q$SELECT public.order_address_lock_state()::text$q$, 'false');
