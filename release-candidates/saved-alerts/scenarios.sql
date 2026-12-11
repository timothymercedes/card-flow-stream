\set S '''00000000-0000-0000-0000-0000000000a1'''
\set T '''00000000-0000-0000-0000-0000000000a2'''
\set H '''00000000-0000-0000-0000-0000000000d1'''
\set N '''00000000-0000-0000-0000-0000000000f1'''
-- Repairs.
select t('repaired: the same listing is now created', :S, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Charizard holo', 45) returning 1) select count(*) from x$$, '1');
select t('repaired: the wishlist member is told once', 'service', $$select t_got('00000000-0000-0000-0000-0000000000b1')$$, '1 | listing: A card on your wishlist "Charizard" was just listed for $45. /market/%');
select t('repaired: a saved-search match is delivered', :S, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Pikachu VMAX', 30) returning 1) select count(*) from x$$, '1');
select t('repaired: the saved-search member is told once', 'service', $$select t_got('00000000-0000-0000-0000-0000000000c1')$$, '1 | listing: New match for "pikachu": Pikachu VMAX /market/%');
select t('a second match within ten minutes does not alert again (unchanged live rule)', :S, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Pikachu V', 9) returning 1) select count(*) from x$$, '1');
select t('still one saved-search alert', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000c1'), 1)$$, '1');
select t('a busy seller at the hourly notice limit can still list; the wishlist notice is skipped, not the listing', :T, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Charizard ex', 60) returning 1) select count(*) from x$$, '1');
select t('the wishlist member still has exactly one alert', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000b1'), 1)$$, '1');
-- Existing hearts.
select t('every existing saved item starts with alerts on', 'service', $$select count(*) filter (where alerts_enabled) || '/' || count(*) from listing_favorites$$, '17/17');
-- The per-item switch.
select t('a member switches alerts off for one saved item', :N, $$select set_listing_alerts('00000000-0000-0000-0000-000000001001', false)$$, 'true');
select t('only that member''s own row changed', 'service', $$select count(*) filter (where not alerts_enabled) || '/' || (select not alerts_enabled from listing_favorites where user_id = '00000000-0000-0000-0000-0000000000f1' and listing_id = '00000000-0000-0000-0000-000000001001') from listing_favorites$$, '1/true');
select t('an item the member has not saved answers false and changes nothing', :N, $$select set_listing_alerts('00000000-0000-0000-0000-000000001005', false)$$, 'false');
select t('a visitor cannot use the switch', null, $$select set_listing_alerts('00000000-0000-0000-0000-000000001001', false)$$, 'ERROR: permission denied%');
select t('a member still cannot change saved items directly', :N, $$update listing_favorites set alerts_enabled = false returning 1$$, 'ERROR: permission denied%');
select t('a member cannot read the alert history', :H, $$select count(*) from saved_listing_alerts$$, 'ERROR: permission denied%');
-- Price drop.
select t('the seller lowers a price from $20 to $15', :S, $$with x as (update listings set price = 15 where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from x$$, '1');
select t('the member who saved it is told, with both prices', 'service', $$select t_got('00000000-0000-0000-0000-0000000000d1')$$, '1 | listing: Price drop: Blue Eyes first edition is now $15.00 (was $20.00) /market/00000000-0000-0000-0000-000000001001');
select t('the member who switched this item off is not told', 'service', $$select t_got('00000000-0000-0000-0000-0000000000f1')$$, '0');
select t('the member with notices off in Notification settings is not told', 'service', $$select t_got('00000000-0000-0000-0000-0000000000e1')$$, '0');
select t('the seller is never alerted about their own item', 'service', $$select t_got('00000000-0000-0000-0000-0000000000a1')$$, '0');
select t('lowering it again within six hours does not alert again', :S, $$with x as (update listings set price = 14 where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from x$$, '1');
select t('still one alert for that member', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000d1'), 1)$$, '1');
select t('raising a price alerts nobody', :S, $$with x as (update listings set price = 25 where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from x$$, '1');
select t('still one alert after the rise', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000d1'), 1)$$, '1');
select t('after six hours a new drop alerts again', 'service', $$with a as (update saved_listing_alerts set sent_at = now() - interval '7 hours' returning 1), x as (update listings set price = 10 where id = '00000000-0000-0000-0000-000000001001' returning 1) select (select count(*) from x)$$, '1');
select t('second alert shows the new prices', 'service', $$select t_got('00000000-0000-0000-0000-0000000000d1')$$, '2 |%Price drop: Blue Eyes first edition is now $10.00 (was $25.00)%');
select t('a lower Buy Now price on an auction alerts', :S, $$with x as (update listings set buy_now_price = 90 where id = '00000000-0000-0000-0000-000000001004' returning 1) select count(*) from x$$, '1');
select t('that alert names the Buy Now prices', 'service', $$select t_got('00000000-0000-0000-0000-0000000000d1')$$, '3 |%Auction with Buy Now is now $90.00 (was $100.00)%');
select t('a private item never alerts', :S, $$with x as (update listings set price = 5 where id = '00000000-0000-0000-0000-000000001003' returning 1) select count(*) from x$$, '1');
select t('no alert for the private item', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000d1'), 1)$$, '3');
-- Back in stock.
select t('the seller adds stock to a sold-out item', :S, $$with x as (update listings set quantity = 5 where id = '00000000-0000-0000-0000-000000001002' returning 1) select count(*) from x$$, '1');
select t('members who saved it are told it is back (the second member also had the Buy Now alert)', 'service', $$select t_got('00000000-0000-0000-0000-0000000000d1') || ' ## ' || t_got('00000000-0000-0000-0000-0000000000f1')$$, '4 |%Back in stock: Sold out sneakers /market/00000000-0000-0000-0000-000000001002% ## 2 |%Back in stock: Sold out sneakers%');
select t('adding more stock to an item that is already available alerts nobody', :S, $$with x as (update listings set quantity = 6 where id = '00000000-0000-0000-0000-000000001002' returning 1) select count(*) from x$$, '1');
select t('still four alerts', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000d1'), 1)$$, '4');
-- The seller's change always goes through.
select t('a seller at the hourly notice limit can still lower a price', :T, $$with x as (update listings set price = 20 where id = '00000000-0000-0000-0000-000000001005' returning price) select price::text from x$$, '20');
select t('that alert was skipped and will be tried at the next drop (nothing recorded as sent)', 'service', $$select left(t_got('00000000-0000-0000-0000-0000000000d1'), 1) || '/' || (select count(*) from saved_listing_alerts where listing_id = '00000000-0000-0000-0000-000000001005')$$, '4/0');
select t('every alert is a kind the notice rules accept', 'service', $$select string_agg(distinct type, ',') from notifications where body <> 'earlier notice'$$, 'listing');
-- Open for trades.
select t('the seller opens a saved item to trades', :S, $$with x as (update listings set accepts_trades = true where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from x$$, '1');
select t('the member who saved it is told it is open for trades', 'service', $$select count(*)::text from notifications where user_id = '00000000-0000-0000-0000-0000000000d1' and type = 'listing' and body = 'Now open for trades: Blue Eyes first edition'$$, '1');
select t('closing and reopening trades within six hours does not alert again', :S, $$with a as (update listings set accepts_trades = false where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from a$$, '1');
select t('reopened', :S, $$with a as (update listings set accepts_trades = true where id = '00000000-0000-0000-0000-000000001001' returning 1) select count(*) from a$$, '1');
select t('still one trade alert, and none for the member who switched this item off or for the seller', 'service', $$select count(*) filter (where user_id = '00000000-0000-0000-0000-0000000000d1')::text || '/' || count(*) filter (where user_id in ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1')) from notifications where body like 'Now open for trades:%'$$, '1/0');
-- Auction ending soon.
select t('an auction ending in three hours alerts nobody yet', 'service', $$with a as (update listings set auction_ends_at = now() + interval '3 hours' where id = '00000000-0000-0000-0000-000000001004' returning 1) select (select count(*) from a)::text || '/' || saved_auction_ending_alerts_due()$$, '1/0');
select t('the saved auction now ends in thirty minutes', 'service', $$with a as (update listings set auction_ends_at = now() + interval '30 minutes' where id = '00000000-0000-0000-0000-000000001004' returning 1) select count(*) from a$$, '1');
select t('the scheduled step alerts the members who saved it', 'service', $$select (saved_auction_ending_alerts_due() >= 1)::text$$, 'true');
select t('the member is told when it ends', 'service', $$select count(*)::text from notifications where user_id = '00000000-0000-0000-0000-0000000000d1' and type = 'listing' and body = 'Ending soon: the auction for Auction with Buy Now that you saved ends in 30 minutes' and link = '/market/00000000-0000-0000-0000-000000001004'$$, '1');
select t('a second run alerts nobody again, and the seller was never alerted', 'service', $$select saved_auction_ending_alerts_due()::text || '/' || (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and body like 'Ending soon:%')$$, '0/0');
select t('a member cannot run the auction step', :N, $$select saved_auction_ending_alerts_due()$$, 'ERROR: permission denied%');
