\set S '''00000000-0000-0000-0000-000000000011'''
\set O '''00000000-0000-0000-0000-00000000000a'''
select t('guards removed: the listing table accepts a vehicle again', :S, $$insert into listings (seller_id,title,department,product_details,price) values ('00000000-0000-0000-0000-000000000011','Recovery car','automotive','{"type":"Cars & SUVs"}',9000) returning 'ok'$$, 'ok');
select t('guards removed: the switch and its history are kept', :O, $$select jsonb_array_length(public.owner_vehicle_marketplace_state()->'history')::text$$, '2');
select t('guards removed: no record was deleted', null, $$select count(*) from listings where id in ('00000000-0000-0000-0000-000000001000','00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000001009')$$, '3');
