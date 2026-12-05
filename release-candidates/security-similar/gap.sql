-- What today's rules allow (run before the fix and after rollback).
SELECT as_user('00000000-0000-0000-0000-0000000000a1');
SELECT 'GAP: unapproved member started a sale show = ' || (tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a1','gap')$$) = 1);
SELECT as_user('00000000-0000-0000-0000-0000000000a3');
SELECT 'GAP: administrator raised a reward = ' || (tries($$UPDATE reward_definitions SET credits = 100000$$) = 1);
SELECT 'GAP: administrator changed boost settings = ' || (tries($$UPDATE listing_boost_settings SET free_hours = 24, custom_cents_per_hour = 1$$) = 1);
SELECT as_admin();
DELETE FROM live_streams; UPDATE reward_definitions SET credits = 10; UPDATE listing_boost_settings SET free_hours = 4, custom_cents_per_hour = 100;
