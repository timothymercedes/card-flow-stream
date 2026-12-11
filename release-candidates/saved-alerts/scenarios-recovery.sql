\set S '''00000000-0000-0000-0000-0000000000a1'''
\set N '''00000000-0000-0000-0000-0000000000f1'''
select t('switch-off: a price drop no longer alerts', 'service', $$with a as (update saved_listing_alerts set sent_at = now() - interval '7 hours' returning 1), x as (update listings set price = 1 where id = '00000000-0000-0000-0000-000000001001' returning 1) select (select count(*) from x) || '/' || left(t_got('00000000-0000-0000-0000-0000000000d1'), 1)$$, '1/6');
select t('switch-off: the per-item switch is closed', :N, $$select set_listing_alerts('00000000-0000-0000-0000-000000001001', true)$$, 'ERROR: permission denied%');
select t('switch-off: saved items, their choices and the alert history are kept', 'service', $$select (select count(*) from listing_favorites) || '/' || (select count(*) filter (where not alerts_enabled) from listing_favorites) || '/' || (select count(*) > 0 from saved_listing_alerts)$$, '17/1/true');
select t('switch-off: sellers can still list when a wishlist matches (the repair stays)', :S, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Charizard gold', 70) returning 1) select count(*) from x$$, '1');
select t('switched off: the auction step can no longer be run by the server', 'service', $$select has_function_privilege('service_role', 'public.saved_auction_ending_alerts_due(integer)', 'EXECUTE')::text$$, 'false');
