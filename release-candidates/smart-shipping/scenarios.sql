\set s1 '00000000-0000-0000-0000-0000000000a1'
\set s2 '00000000-0000-0000-0000-0000000000a2'
\set o '00000000-0000-0000-0000-000000001079'
-- Profiles
select t('the server saves a seller''s profiles', null, $$insert into seller_shipping_profiles (seller_id, profiles, assignments) values ('00000000-0000-0000-0000-0000000000a1', '[{"id":"p1","name":"Cards"}]', '{"storeDefault":"p1"}') returning 'saved'$$, 'saved');
select t('the seller reads their own profiles', :'s1', $$select (profiles->0->>'name') from seller_shipping_profiles$$, 'Cards');
select t('another seller sees nothing', :'s2', $$select count(*)::text from seller_shipping_profiles$$, '0');
select t('a visitor cannot read profiles', 'anon', $$select count(*)::text from seller_shipping_profiles$$, 'ERROR: permission denied%');
select t('a browser cannot create profiles', :'s2', $$insert into seller_shipping_profiles (seller_id) values ('00000000-0000-0000-0000-0000000000a2') returning 'saved'$$, 'ERROR: permission denied%');
select t('a browser cannot change its own profiles', :'s1', $$update seller_shipping_profiles set profiles = '[]' returning 'changed'$$, 'ERROR: permission denied%');
select t('a browser cannot delete profiles', :'s1', $$delete from seller_shipping_profiles returning 'deleted'$$, 'ERROR: permission denied%');
select t('a save raises the version', null, $$update seller_shipping_profiles set profiles = '[{"id":"p1","name":"Cards"},{"id":"p2","name":"Boxes"}]' where seller_id = '00000000-0000-0000-0000-0000000000a1' returning version::text$$, '2');
select t('more than 20 profiles are refused', null, $$update seller_shipping_profiles set profiles = (select jsonb_agg(jsonb_build_object('id', g::text)) from generate_series(1, 21) g) returning 'saved'$$, 'ERROR:%seller_shipping_profiles_count%');
select t('a list that is not a list is refused', null, $$update seller_shipping_profiles set profiles = '{}' returning 'saved'$$, 'ERROR:%seller_shipping_profiles_%');
-- Ledger
select t('the server records the shipping a buyer paid', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'buyer_paid', 80, 'buyer', 'ch_test') returning 'recorded'$$, 'recorded');
select t('the same line cannot be recorded twice', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'buyer_paid', 80, 'buyer', 'ch_test') returning 'recorded'$$, 'ERROR:%shipping_ledger_once%');
select t('with no postage bought, the whole payment is unassigned', null, $$select shipping_ledger_unassigned_cents('00000000-0000-0000-0000-000000001079')::text$$, '80');
select t('a ledger line cannot be changed', null, $$update shipping_ledger set amount_cents = 1 returning 'changed'$$, 'ERROR: %permission denied%');
select t('a ledger line cannot be deleted', null, $$delete from shipping_ledger returning 'deleted'$$, 'ERROR: %permission denied%');
select t('the seller cannot read the ledger', :'s1', $$select count(*)::text from shipping_ledger$$, 'ERROR: permission denied%');
select t('a visitor cannot read the ledger', 'anon', $$select count(*)::text from shipping_ledger$$, 'ERROR: permission denied%');
select t('a browser cannot add a ledger line', :'s1', $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'allocation', 80, 'seller', 'x') returning 'recorded'$$, 'ERROR: permission denied%');
select t('a browser cannot ask for the unassigned amount', :'s1', $$select shipping_ledger_unassigned_cents('00000000-0000-0000-0000-000000001079')::text$$, 'ERROR: permission denied%');
select t('an unknown kind of line is refused', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'profit', 80, 'platform', 'x') returning 'recorded'$$, 'ERROR:%shipping_ledger_kind_check%');
select t('postage bought lowers what is unassigned', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'postage_purchased', 73, 'platform', 'label_1') returning shipping_ledger_unassigned_cents(order_id)::text$$, '%');
select t('unassigned is now 7 cents', null, $$select shipping_ledger_unassigned_cents('00000000-0000-0000-0000-000000001079')::text$$, '7');
select t('a refunded label returns to unassigned', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'production', 'postage_refunded', 73, 'platform', 'label_1') returning 'recorded'$$, 'recorded');
select t('unassigned is back to 80 cents', null, $$select shipping_ledger_unassigned_cents('00000000-0000-0000-0000-000000001079')::text$$, '80');
select t('test lines never enter the balance', null, $$insert into shipping_ledger (order_id, seller_id, environment, kind, amount_cents, funder, reference) values ('00000000-0000-0000-0000-000000001079', '00000000-0000-0000-0000-0000000000a1', 'test', 'buyer_paid', 500, 'buyer', 'test_1') returning shipping_ledger_unassigned_cents(order_id)::text$$, '%');
select t('unassigned is still 80 cents', null, $$select shipping_ledger_unassigned_cents('00000000-0000-0000-0000-000000001079')::text$$, '80');
select t('existing orders are unchanged by the package', null, $$select (t_fp() = (select v from t_keep where k = 'orders_before'))::text$$, 'true');
