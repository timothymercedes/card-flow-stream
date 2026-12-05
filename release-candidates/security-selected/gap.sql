-- What today's rules allow (run before the fix and after rollback).
SELECT as_user('00000000-0000-0000-0000-0000000000a1');
SELECT 'GAP: unapproved member posted a sale listing = ' || (tries($$INSERT INTO listings (seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000a1','gap',5)$$) = 1);
SELECT as_user('00000000-0000-0000-0000-0000000000a3');
SELECT 'GAP: administrator raised wheel credits = ' || (tries($$UPDATE collection_wheel_slots SET credits = 100000$$) = 1);
SELECT 'GAP: administrator lowered Bazaar pricing = ' || (tries($$UPDATE bazaar_pricing_rules SET markup_percent = 0, min_profit_cents = 0$$) = 1);
SELECT as_admin();
DELETE FROM listings; UPDATE collection_wheel_slots SET credits = 10; UPDATE bazaar_pricing_rules SET markup_percent = 15, min_profit_cents = 300;
