\set m '00000000-0000-0000-0000-0000000000a1'
\set s '00000000-0000-0000-0000-0000000000a2'
\set a '00000000-0000-0000-0000-0000000000a3'
\set o '00000000-0000-0000-0000-0000000000a4'
SELECT as_user(:'m');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a1','sale',5)$$) = -1, 'unapproved member cannot post a buy-now listing');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,is_auction,listing_type) VALUES ('00000000-0000-0000-0000-0000000000a1','auc',true,'auction')$$) = -1, 'unapproved member cannot post an auction');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,visibility) VALUES ('00000000-0000-0000-0000-0000000000a1','draft','draft')$$) = -1, 'unapproved member cannot save a sale draft');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,listing_type,price) VALUES ('00000000-0000-0000-0000-0000000000a1','priced trade','trade',5)$$) = -1, 'a "trade" label with a price is still refused');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,listing_type,accepts_offers) VALUES ('00000000-0000-0000-0000-0000000000a1','offer trade','trade',true)$$) = -1, 'a "trade" label that takes offers is still refused');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,listing_type) VALUES ('00000000-0000-0000-0000-0000000000a1','trade','trade')$$) = 1, 'unapproved member can still post a trade-only Vault listing');
SELECT expect(tries($$UPDATE listings SET title='trade 2', auction_status='cancelled' WHERE title='trade'$$) = 1, 'and can still edit or cancel that trade listing');
SELECT expect(tries($$UPDATE listings SET listing_type='buy_now', price=9 WHERE title='trade 2'$$) = -1, 'but cannot turn it into a sale listing');
SELECT expect(tries($$UPDATE listings SET buy_now_price=9 WHERE title='trade 2'$$) = -1, 'nor add a price to it');
SELECT as_user(:'s');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a2','ok',5)$$) = 1, 'approved seller posts a sale listing as before');
SELECT expect(tries($$UPDATE listings SET price=6 WHERE title='ok'$$) = 1, 'approved seller edits it as before');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a1','spoof',5)$$) = -1, 'nobody can post under another account');
SELECT as_admin(); UPDATE profiles SET seller_status='none' WHERE id=:'s'; SELECT as_user(:'s');
SELECT expect(tries($$UPDATE listings SET auction_status='cancelled' WHERE title='ok'$$) = 1, 'a seller whose approval ended can still cancel an existing listing');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a2','new',5)$$) = -1, 'but cannot post new sale listings');
SELECT as_user(:'a');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price,channel) VALUES ('00000000-0000-0000-0000-0000000000a3','store',5,'pb_store')$$) = 1, 'administrator PB Store posting is unchanged');
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a3','mkt',5)$$) = -1, 'an unapproved administrator gets no Marketplace exemption');
SELECT expect(tries($$UPDATE listings SET channel='marketplace' WHERE title='store'$$) = -1, 'a PB Store post cannot be moved to Marketplace without approval');
SELECT as_service();
SELECT expect(tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a1','job',5)$$) = 1, 'server-side jobs keep working');
-- Wheel rewards
SELECT as_user(:'a');
SELECT expect(tries($$UPDATE collection_wheel_slots SET credits = 100000$$) = 0, 'administrator cannot change wheel rewards');
SELECT expect(tries($$INSERT INTO collection_wheel_slots (label, credits) VALUES ('x', 100000)$$) = -1, 'administrator cannot add wheel rewards');
SELECT expect(tries($$DELETE FROM collection_wheel_slots$$) = 0, 'administrator cannot delete wheel rewards');
SELECT expect((SELECT count(*) FROM collection_wheel_slots) = 1, 'administrator still sees wheel rewards');
SELECT expect(peek($$SELECT credits FROM collection_wheel_slots$$) = '10', 'wheel reward amount is untouched');
SELECT as_user(:'m');
SELECT expect(tries($$UPDATE collection_wheel_slots SET credits = 100000$$) = 0, 'member cannot change wheel rewards');
SELECT as_user(:'o');
SELECT expect(tries($$UPDATE collection_wheel_slots SET credits = 25$$) = 1, 'website owner changes wheel rewards');
-- Bazaar pricing
SELECT as_user(:'a');
SELECT expect(tries($$UPDATE bazaar_pricing_rules SET markup_percent = 0, min_profit_cents = 0$$) = 0, 'administrator cannot change Bazaar pricing');
SELECT expect(tries($$INSERT INTO bazaar_pricing_rules (scope, markup_percent) VALUES ('x', 0)$$) = -1, 'administrator cannot add a pricing rule');
SELECT expect(tries($$DELETE FROM bazaar_pricing_rules$$) = 0, 'administrator cannot delete pricing rules');
SELECT expect((SELECT count(*) FROM bazaar_pricing_rules) = 1, 'administrator still reads pricing rules');
SELECT as_user(:'m');
SELECT expect((SELECT count(*) FROM bazaar_pricing_rules) = 0, 'members still cannot read pricing rules');
SELECT as_user(:'o');
SELECT expect(tries($$UPDATE bazaar_pricing_rules SET markup_percent = 16$$) = 1, 'website owner changes Bazaar pricing');
SELECT as_service();
SELECT expect((SELECT count(*) FROM bazaar_pricing_rules) = 1, 'checkout and catalog jobs still read pricing');
SELECT as_admin();
DELETE FROM listings; UPDATE profiles SET seller_status='approved' WHERE id=:'s'; UPDATE collection_wheel_slots SET credits = 10; UPDATE bazaar_pricing_rules SET markup_percent = 15, min_profit_cents = 300;
