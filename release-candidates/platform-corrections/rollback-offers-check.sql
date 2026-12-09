SET session_replication_role = replica; UPDATE public.offers SET expires_at = now() - interval '1 minute' WHERE id = '00000000-0000-0000-0000-000000003243'; SET session_replication_role = DEFAULT;
SELECT public.t($n$B.21b$n$, 'authenticated', '00000000-0000-0000-0000-000000000006', $q$SELECT public.buyer_counter_listing_offer('00000000-0000-0000-0000-000000003243', 70)->>'reason'$q$, 'expired');
SELECT public.t($n$B.22 a buyer can still simply decline a counter$n$, 'service_role', NULL, $q$SELECT count(*) FROM pg_proc WHERE proname = 'buyer_answer_listing_counter'$q$, '1');
