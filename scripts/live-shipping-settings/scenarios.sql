\set seller '''00000000-0000-4000-8000-000000000051'''
\set buyer '''00000000-0000-4000-8000-000000000061'''
\set st2 '''30000000-0000-4000-8000-000000000002'''
\set st3 '''30000000-0000-4000-8000-000000000003'''
\set st4 '''30000000-0000-4000-8000-000000000004'''
\set st5 '''30000000-0000-4000-8000-000000000005'''
SELECT t('1 applying the change left the existing order and ended show untouched', (SELECT shipping_settings_snapshot IS NULL AND shipping_amount = 4.25 FROM orders WHERE id = '20000000-0000-4000-8000-000000000001')
  AND (SELECT shipping_price = 4.25 AND shipping_method = 'Bubble Mailer' FROM live_streams WHERE id = '30000000-0000-4000-8000-000000000001'));
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
INSERT INTO live_shipping_settings (seller_id, preset, method, price_cents, weight_oz, rules) VALUES (:seller, 'bubble', 'Bubble Mailer (tracked)', 450, 4, '{"combine_per_buyer": true}');
SELECT t('2 the seller sets shipping once (version 1)', (SELECT version = 1 AND price_cents = 450 FROM live_shipping_settings));
INSERT INTO live_streams (id, seller_id) VALUES (:st2, :seller);
SELECT t('3 a new show starts with the saved method and price, with no setup', (SELECT shipping_price = 4.50 AND shipping_method = 'Bubble Mailer (tracked)' FROM live_streams WHERE id = :st2));
RESET ROLE; SET ROLE service_role;
INSERT INTO orders (buyer_id, seller_id, stream_id, title, quantity, amount, shipping_amount) VALUES
  (:buyer, :seller, :st2, 'Single card', 1, 9.50, 4.50), (:buyer, :seller, :st2, 'Bulk lot of 50 cards', 1, 34.50, 4.50),
  (:buyer, :seller, :st2, 'Three packs', 3, 19.50, 4.50), (:buyer, :seller, :st2, 'Sealed figure', 1, 44.50, 4.50);
SELECT t('4 four sales in a row (single card, bulk lot, several items, other merchandise) all use the same saved shipping; nothing resets between sales',
  (SELECT count(*) = 4 AND count(DISTINCT shipping_settings_snapshot - 'captured_at') = 1 FROM orders WHERE stream_id = :st2)
  AND (SELECT shipping_price = 4.50 AND shipping_method = 'Bubble Mailer (tracked)' FROM live_streams WHERE id = :st2));
SELECT t('5 each order keeps a copy: price, method, package settings, rules and settings version',
  (SELECT bool_and(shipping_settings_snapshot->>'shipping_price_cents' = '450' AND shipping_settings_snapshot->>'shipping_method' = 'Bubble Mailer (tracked)'
     AND shipping_settings_snapshot->'saved_settings'->>'preset' = 'bubble' AND shipping_settings_snapshot->'saved_settings'->>'weight_oz' = '4'
     AND shipping_settings_snapshot->'saved_settings'->'rules'->>'combine_per_buyer' = 'true' AND shipping_settings_snapshot->'saved_settings'->>'version' = '1') FROM orders WHERE stream_id = :st2));
UPDATE live_streams SET status = 'ended', ended_at = now() WHERE id = :st2;
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('6 ending the show does not clear the saved settings', (SELECT price_cents = 450 AND version = 1 FROM live_shipping_settings));
INSERT INTO live_streams (id, seller_id) VALUES (:st3, :seller);
SELECT t('7 the next show starts with the same shipping again', (SELECT shipping_price = 4.50 AND shipping_method = 'Bubble Mailer (tracked)' FROM live_streams WHERE id = :st3));
UPDATE live_shipping_settings SET price_cents = 450 WHERE seller_id = :seller;
SELECT t('8 saving without changing anything keeps version 1', (SELECT version = 1 FROM live_shipping_settings));
UPDATE live_shipping_settings SET preset = 'small_box', method = 'Small Box (tracked)', price_cents = 895, weight_oz = 12 WHERE seller_id = :seller;
SELECT t('9 the seller changes shipping on purpose: version 2', (SELECT version = 2 AND price_cents = 895 FROM live_shipping_settings));
SELECT t('10 the change did not touch any existing order', (SELECT bool_and(shipping_amount = 4.50 AND shipping_settings_snapshot->>'shipping_price_cents' = '450' AND shipping_settings_snapshot->'saved_settings'->>'version' = '1') FROM orders WHERE stream_id = :st2));
INSERT INTO live_streams (id, seller_id) VALUES (:st4, :seller);
RESET ROLE; SET ROLE service_role;
INSERT INTO orders (buyer_id, seller_id, stream_id, title, amount, shipping_amount) VALUES (:buyer, :seller, :st4, 'After the change', 28.95, 8.95);
SELECT t('11 only future shows and orders use the new settings', (SELECT shipping_price = 8.95 AND shipping_method = 'Small Box (tracked)' FROM live_streams WHERE id = :st4)
  AND (SELECT shipping_settings_snapshot->>'shipping_price_cents' = '895' AND shipping_settings_snapshot->'saved_settings'->>'version' = '2' FROM orders WHERE stream_id = :st4));
SELECT t('12 the copy on an order cannot be edited, even by the server', denied($$UPDATE orders SET shipping_settings_snapshot = '{}'::jsonb WHERE stream_id = '30000000-0000-4000-8000-000000000002'$$, 'cannot be changed'));
INSERT INTO orders (buyer_id, seller_id, stream_id, title, shipping_settings_snapshot) VALUES (:buyer, :seller, :st4, 'Forged copy', '{"shipping_price_cents": 1}');
SELECT t('13 a copy supplied by the caller is ignored; the real settings are recorded', (SELECT shipping_settings_snapshot->>'shipping_price_cents' = '895' FROM orders WHERE title = 'Forged copy'));
INSERT INTO orders (buyer_id, seller_id, title, amount, shipping_amount) VALUES (:buyer, :seller, 'Marketplace order', 10, 2);
SELECT t('14 Marketplace orders are not affected (no Live copy)', (SELECT shipping_settings_snapshot IS NULL FROM orders WHERE title = 'Marketplace order'));
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000051';
SELECT t('15 the seller cannot edit the copy on their own order', denied($$UPDATE orders SET shipping_settings_snapshot = NULL WHERE title = 'After the change'$$, 'cannot be changed'));
INSERT INTO live_streams (id, seller_id, shipping_price, shipping_method) VALUES (:st5, :seller, 1.00, 'Custom for this show');
SELECT t('16 a show created with its own shipping keeps it', (SELECT shipping_price = 1.00 AND shipping_method = 'Custom for this show' FROM live_streams WHERE id = :st5));
SELECT t('17 invalid settings are refused (negative price, unknown package)', denied($$UPDATE live_shipping_settings SET price_cents = -1$$, 'check') AND denied($$UPDATE live_shipping_settings SET preset = 'crate'$$, 'check'));
SET test.uid = '00000000-0000-4000-8000-000000000052';
SELECT t('18 another seller cannot see or change these settings, or save settings in someone else''s name', (SELECT count(*) FROM live_shipping_settings) = 0
  AND denied($$INSERT INTO live_shipping_settings (seller_id, preset, method, price_cents, weight_oz) VALUES ('00000000-0000-4000-8000-000000000061', 'pwe', 'x', 1, 1)$$, 'row-level security'));
UPDATE live_shipping_settings SET price_cents = 1;
INSERT INTO live_streams (id, seller_id) VALUES ('30000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000052');
RESET ROLE; SET ROLE service_role;
INSERT INTO orders (buyer_id, seller_id, stream_id, title) VALUES (:buyer, '00000000-0000-4000-8000-000000000052', '30000000-0000-4000-8000-000000000006', 'No saved settings');
SELECT t('19 first seller''s settings unchanged by the other seller''s attempt', (SELECT price_cents = 895 FROM live_shipping_settings WHERE seller_id = :seller));
SELECT t('20 a seller with nothing saved: the show is left as created and the order still records what the show used', (SELECT shipping_method IS NULL FROM live_streams WHERE id = '30000000-0000-4000-8000-000000000006')
  AND (SELECT shipping_settings_snapshot->>'shipping_price_cents' = '0' AND shipping_settings_snapshot->'saved_settings' = 'null'::jsonb FROM orders WHERE title = 'No saved settings'));
RESET ROLE; SET ROLE anon;
SELECT t('21 a signed-out visitor cannot read saved settings', denied($$SELECT * FROM live_shipping_settings$$, 'permission denied'));
RESET ROLE;
