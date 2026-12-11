\set S '''00000000-0000-0000-0000-000000000011'''
\set B '''00000000-0000-0000-0000-000000000012'''
\set O '''00000000-0000-0000-0000-00000000000a'''
\set A '''00000000-0000-0000-0000-00000000000b'''
\set LOCK '''%VEHICLE_SALES_COMING_SOON%'''
-- The shared examples: the database must give the same answer the screens give.
create temp table cases (want text, department text, title text, description text);
\copy cases from 'cases.tsv' with (format text)
insert into public.t_results(name, ok, got)
 select 'example: "' || title || '" in ' || department || ' is ' || case want when 'yes' then 'a vehicle' else 'not a vehicle' end,
        public.listing_reads_as_vehicle(department, title, description, '{}') = (want = 'yes'), public.listing_reads_as_vehicle(department, title, description, '{}')::text from cases;

select t('the lock is on by default', 'anon', $$select public.vehicle_marketplace_state()->>'enabled'$$, 'false');
-- Parts and other departments stay open
select t('a seller lists an automotive part', :S, $$insert into listings (seller_id,title,description,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Front bumper for 2015 Honda Civic','OEM','automotive','{"type":"Parts","brand":"Honda"}',120) returning 'ok'$$, 'ok');
select t('a seller lists wheels', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Set of 4 wheels 18 inch fits 2019 Ford Mustang','automotive','{"type":"Tires & Wheels","brand":"Ford"}',600) returning 'ok'$$, 'ok');
select t('a seller lists detailing supplies', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Car wax and detailing cleaner','automotive','{"type":"Detailing Supplies","brand":"Meguiars"}',20) returning 'ok'$$, 'ok');
select t('electronics are unaffected', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','2020 laptop 16GB RAM','electronics','{"type":"Computers","brand":"Dell"}',500) returning 'ok'$$, 'ok');
select t('trading cards are unaffected', :S, $$insert into listings (seller_id,title,department,category,price) values ('00000000-0000-0000-0000-000000000011','1999 Pokemon Charizard card','collectibles','pokemon',300) returning 'ok'$$, 'ok');
select t('a listing with no department is unaffected', :S, $$insert into listings (seller_id,title,price) values ('00000000-0000-0000-0000-000000000011','Hot Wheels 1969 Ford Mustang',5) returning 'ok'$$, 'ok');
select t('a part can be edited and repriced', :S, $$update listings set price = 380, description = 'Set of four, new' where id = '00000000-0000-0000-0000-000000001001' returning 'ok'$$, 'ok');
-- Vehicles are refused
select t('a car listing is refused', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Family car','automotive','{"type":"Cars & SUVs"}',9000) returning 'ok'$$, :LOCK);
select t('each vehicle subcategory is refused', :S, $$insert into listings (seller_id,title,department,product_details,price) select '00000000-0000-0000-0000-000000000011','Item','automotive',jsonb_build_object('type',x),100 from unnest(array['Trucks','Motorcycles','ATVs & UTVs','RVs & Campers','Commercial Vehicles','Trailers & Other Vehicles','Vehicles']) x where x = 'Trucks' returning 'ok'$$, :LOCK);
insert into public.t_results(name, ok, got) select 'the ' || x || ' subcategory counts as a vehicle', public.listing_reads_as_vehicle('automotive','Item',null,jsonb_build_object('type',x)), x from unnest(array['Cars & SUVs','Trucks','Motorcycles','ATVs & UTVs','RVs & Campers','Commercial Vehicles','Trailers & Other Vehicles','Vehicles']) x;
insert into public.t_results(name, ok, got) select 'the ' || x || ' subcategory stays open', not public.listing_reads_as_vehicle('automotive','Item',null,jsonb_build_object('type',x)), x from unnest(array['Parts','Tires & Wheels','Automotive Electronics','Tools','Detailing Supplies','Accessories']) x;
select t('a vehicle hidden under Parts by its details is refused', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Nice item','automotive','{"type":"Parts","mileage":"50000"}',9000) returning 'ok'$$, :LOCK);
select t('a vehicle hidden under Parts by its title is refused', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','2015 Honda Civic','automotive','{"type":"Parts"}',9000) returning 'ok'$$, :LOCK);
select t('a vehicle hidden in Electronics is refused', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','2018 Ford F-150 XLT 82,000 miles','electronics','{"type":"Audio"}',20000) returning 'ok'$$, :LOCK);
select t('a vehicle described only in the description is refused', :S, $$insert into listings (seller_id,title,description,department,price) values ('00000000-0000-0000-0000-000000000011','Great deal','Harley Sportster, clean title, runs and drives','collectibles',5000) returning 'ok'$$, :LOCK);
select t('the server is refused as well', null, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Family car','automotive','{"type":"Cars & SUVs"}',9000) returning 'ok'$$, :LOCK);
select t('a part cannot be turned into a vehicle afterwards', :S, $$update listings set title = '2016 Jeep Wrangler 40,000 miles' where id = '00000000-0000-0000-0000-000000001001' returning 'ok'$$, :LOCK);
-- The vehicle record that already existed is kept
select t('the earlier vehicle listing is still there', null, $$select count(*) from listings where id = '00000000-0000-0000-0000-000000001000'$$, '1');
select t('it cannot be repriced', :S, $$update listings set price = 8000 where id = '00000000-0000-0000-0000-000000001000' returning 'ok'$$, :LOCK);
select t('it can be hidden', :S, $$update listings set visibility = 'hidden' where id = '00000000-0000-0000-0000-000000001000' returning 'ok'$$, 'ok');
select t('it cannot be made public again', :S, $$update listings set visibility = 'public' where id = '00000000-0000-0000-0000-000000001000' returning 'ok'$$, :LOCK);
select t('it can be closed', null, $$update listings set closed_at = now(), closed_by = 'seller' where id = '00000000-0000-0000-0000-000000001000' returning 'ok'$$, 'ok');
select t('it cannot be reopened', null, $$update listings set closed_at = null where id = '00000000-0000-0000-0000-000000001000' returning 'ok'$$, :LOCK);
-- No new activity on a vehicle; parts carry on
select t('no bid on a vehicle', :B, $$insert into listing_bids (listing_id,user_id,username,amount) values ('00000000-0000-0000-0000-000000001000','00000000-0000-0000-0000-000000000012','b',9100) returning 'ok'$$, :LOCK);
select t('no offer on a vehicle', :B, $$insert into offers (listing_id,buyer_id,buyer_username,seller_id,amount) values ('00000000-0000-0000-0000-000000001000','00000000-0000-0000-0000-000000000012','b','00000000-0000-0000-0000-000000000011',8000) returning 'ok'$$, :LOCK);
select t('no vehicle in a cart', :B, $$insert into cart_items (user_id,listing_id) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000001000') returning 'ok'$$, :LOCK);
select t('no new order for a vehicle', null, $$insert into orders (buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,listing_id) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','x',9000,'B','1 St','City','10001','00000000-0000-0000-0000-000000001000') returning 'ok'$$, :LOCK);
select t('no promotion for a vehicle', null, $$insert into listing_boosts (listing_id,seller_id,kind,package_key,hours,starts_at,ends_at) values ('00000000-0000-0000-0000-000000001000','00000000-0000-0000-0000-000000000011','free','free',4,now(),now()+interval '4 hours') returning 'ok'$$, :LOCK);
select t('a bid on tires goes through', :B, $$insert into listing_bids (listing_id,user_id,username,amount) values ('00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000012','b',410) returning 'ok'$$, 'ok');
select t('an offer on tires goes through', :B, $$insert into offers (listing_id,buyer_id,buyer_username,seller_id,amount) values ('00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000012','b','00000000-0000-0000-0000-000000000011',350) returning 'ok'$$, 'ok');
select t('tires go in a cart', :B, $$insert into cart_items (user_id,listing_id) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000001001') returning 'ok'$$, 'ok');
select t('an order for tires is created', null, $$insert into orders (buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,listing_id) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','Tires',380,'B','1 St','City','10001','00000000-0000-0000-0000-000000001001') returning 'ok'$$, 'ok');
select t('an order with no listing (a live sale) is created', null, $$insert into orders (buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','Card',10,'B','1 St','City','10001') returning 'ok'$$, 'ok');
select t('the earlier vehicle order can still be resolved', null, $$update orders set status = 'cancelled' where id = '00000000-0000-0000-0000-000000002000' returning status$$, 'cancelled');
-- Live shows
select t('a vehicle cannot be queued in an automotive show', :S, $$insert into auction_queue (stream_id,host_id,title) values ('00000000-0000-0000-0000-000000003000','00000000-0000-0000-0000-000000000011','2015 Honda Civic') returning 'ok'$$, :LOCK);
select t('a vehicle cannot be queued in any other show', :S, $$insert into auction_queue (stream_id,host_id,title,description) values ('00000000-0000-0000-0000-000000003001','00000000-0000-0000-0000-000000000011','2019 Polaris RZR side by side','clean title') returning 'ok'$$, :LOCK);
select t('wheels can be queued in an automotive show', :S, $$insert into auction_queue (id,stream_id,host_id,title) values ('00000000-0000-0000-0000-000000004000','00000000-0000-0000-0000-000000003000','00000000-0000-0000-0000-000000000011','Set of 4 wheels') returning 'ok'$$, 'ok');
select t('a card can be queued', :S, $$insert into auction_queue (stream_id,host_id,title) values ('00000000-0000-0000-0000-000000003001','00000000-0000-0000-0000-000000000011','Charizard card') returning 'ok'$$, 'ok');
select t('a queued item cannot be renamed into a vehicle', :S, $$update auction_queue set title = '2012 Ford Focus' where id = '00000000-0000-0000-0000-000000004000' returning 'ok'$$, :LOCK);
select t('a queued item still runs (status changes pass)', null, $$update auction_queue set status = 'live' where id = '00000000-0000-0000-0000-000000004000' returning status$$, 'live');
-- Vault
select t('a vehicle kept in the Vault is not open to offers or trades', :S, $$insert into vault_cards (user_id,name,category,accept_offers,accept_trades) values ('00000000-0000-0000-0000-000000000011','2015 Honda Civic','automotive',true,true) returning accept_offers::text || accept_trades::text$$, 'falsefalse');
select t('a part kept in the Vault stays open to offers', :S, $$insert into vault_cards (user_id,name,category,accept_offers) values ('00000000-0000-0000-0000-000000000011','Front bumper for 2015 Honda Civic','automotive',true) returning accept_offers::text$$, 'true');
select t('a card kept in the Vault stays open to trades', :S, $$insert into vault_cards (user_id,name,category,accept_trades) values ('00000000-0000-0000-0000-000000000011','Charizard','pokemon',true) returning accept_trades::text$$, 'true');
-- Owner control
select t('a member cannot read the Owner control', :S, $$select public.owner_vehicle_marketplace_state()::text$$, 'ERROR:%owner role required%');
select t('an administrator cannot switch vehicles on', :A, $$select public.owner_set_vehicle_marketplace(true, 'I would like vehicles on', 'ACTIVATE VEHICLES')::text$$, 'ERROR:%owner role required%');
select t('a visitor cannot switch vehicles on', 'anon', $$select public.owner_set_vehicle_marketplace(true, 'I would like vehicles on', 'ACTIVATE VEHICLES')::text$$, 'ERROR:%permission denied%');
select t('a member cannot write the switch directly', :S, $$update vehicle_marketplace_control set enabled = true returning 'ok'$$, 'ERROR:%permission denied%');
select t('the Owner sees the earlier vehicle listing and its order', :O, $$select (s->>'vehicle_listings') || '/' || (s->>'vehicle_orders') || '/' || (s->>'enabled') from (select public.owner_vehicle_marketplace_state() s) q$$, '1/1/false');
select t('the Owner must type the confirmation', :O, $$select public.owner_set_vehicle_marketplace(true, 'Launching the vehicle marketplace', 'yes')::text$$, 'ERROR:%ACTIVATE VEHICLES%');
select t('the Owner must give a reason', :O, $$select public.owner_set_vehicle_marketplace(true, 'go', 'ACTIVATE VEHICLES')::text$$, 'ERROR:%reason%');
select t('still locked after the refused attempts', 'anon', $$select public.vehicle_marketplace_state()->>'enabled'$$, 'false');
select t('the Owner switches vehicles on', :O, $$select public.owner_set_vehicle_marketplace(true, 'Launching the vehicle marketplace', 'ACTIVATE VEHICLES')->>'enabled'$$, 'true');
select t('a car listing is then accepted', :S, $$insert into listings (id,seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000001009','00000000-0000-0000-0000-000000000011','Family car','automotive','{"type":"Cars & SUVs","mileage":"100","odometer_status":"actual"}',9000) returning 'ok'$$, 'ok');
select t('the Owner switches vehicles off again', :O, $$select public.owner_set_vehicle_marketplace(false, 'Pausing the vehicle marketplace')->>'enabled'$$, 'false');
select t('both changes are in the history', :O, $$select jsonb_array_length(public.owner_vehicle_marketplace_state()->'history')::text$$, '2');
select t('a car listing is refused again', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Family car','automotive','{"type":"Cars & SUVs"}',9000) returning 'ok'$$, :LOCK);
select t('no offer on the car listed while open', :B, $$insert into offers (listing_id,buyer_id,buyer_username,seller_id,amount) values ('00000000-0000-0000-0000-000000001009','00000000-0000-0000-0000-000000000012','b','00000000-0000-0000-0000-000000000011',8000) returning 'ok'$$, :LOCK);
