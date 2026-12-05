\set m '00000000-0000-0000-0000-0000000000a1'
\set s '00000000-0000-0000-0000-0000000000a2'
\set a '00000000-0000-0000-0000-0000000000a3'
\set o '00000000-0000-0000-0000-0000000000a4'
-- Sale shows
SELECT as_user(:'m');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a1','sale')$$) = -1, 'unapproved member cannot start a sale show');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title,status) VALUES ('00000000-0000-0000-0000-0000000000a1','later','scheduled')$$) = -1, 'nor schedule one');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title,mode) VALUES ('00000000-0000-0000-0000-0000000000a1','half','show_off')$$) = -1, 'a half-Flex label (mode only) is still refused');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title,stream_type) VALUES ('00000000-0000-0000-0000-0000000000a1','half2','show_off')$$) = -1, 'a half-Flex label (type only) is still refused');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title,mode,stream_type) VALUES ('00000000-0000-0000-0000-0000000000a1','flex','show_off','show_off')$$) = 1, 'unapproved member can still start a Flex show');
SELECT expect(tries($$UPDATE live_streams SET status='ended', is_active=false WHERE title='flex'$$) = 1, 'and can still end it');
SELECT expect(tries($$UPDATE live_streams SET mode='auction', stream_type='auction' WHERE title='flex'$$) = -1, 'but cannot turn it into a sale show');
SELECT expect(tries($$UPDATE live_streams SET stream_type='auction' WHERE title='flex'$$) = -1, 'not even halfway');
SELECT as_user(:'s');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a2','ok')$$) = 1, 'approved seller starts a sale show as before');
SELECT expect(tries($$UPDATE live_streams SET title='ok 2' WHERE title='ok'$$) = 1, 'and runs it as before');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a1','spoof')$$) = -1, 'nobody can start a show under another account');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title,status,recurrence,scheduled_for) VALUES ('00000000-0000-0000-0000-0000000000a2','weekly','scheduled','weekly',now())$$) = 1, 'approved seller schedules a recurring show');
SELECT as_admin(); UPDATE profiles SET seller_status='none' WHERE id=:'s'; SELECT as_user(:'s');
SELECT expect(tries($$UPDATE live_streams SET status='ended', is_active=false WHERE title='ok 2'$$) = 1, 'a seller whose approval ended can still end a running show');
SELECT expect(tries($$UPDATE live_streams SET status='ended' WHERE title='weekly' AND recurrence_parent_id IS NULL$$) = 1, 'and ending a recurring show is not blocked by its next copy');
SELECT expect(peek($$SELECT count(*) FROM live_streams WHERE title='weekly'$$) = '2', 'the next recurring copy was still created');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a2','new')$$) = -1, 'but cannot start new sale shows');
SELECT as_user(:'a');
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a3','adm')$$) = -1, 'an unapproved administrator gets no exemption');
SELECT as_service();
SELECT expect(tries($$INSERT INTO live_streams (seller_id,title) VALUES ('00000000-0000-0000-0000-0000000000a1','job')$$) = 1, 'server-side jobs keep working');
-- Reward definitions
SELECT as_user(:'a');
SELECT expect(tries($$UPDATE reward_definitions SET credits = 100000$$) = 0, 'administrator cannot change reward definitions');
SELECT expect(tries($$INSERT INTO reward_definitions (slug, credits) VALUES ('x', 100000)$$) = -1, 'administrator cannot add reward definitions');
SELECT expect(tries($$DELETE FROM reward_definitions$$) = 0, 'administrator cannot delete reward definitions');
SELECT expect((SELECT count(*) FROM reward_definitions) = 1, 'administrator still sees reward definitions');
SELECT expect(peek($$SELECT credits FROM reward_definitions$$) = '10', 'reward amount is untouched');
SELECT as_user(:'m');
SELECT expect(tries($$UPDATE reward_definitions SET credits = 100000$$) = 0, 'member cannot change reward definitions');
SELECT expect((SELECT count(*) FROM reward_definitions) = 1, 'member still sees active rewards');
SELECT as_user(:'o');
SELECT expect(tries($$UPDATE reward_definitions SET credits = 25$$) = 1, 'website owner changes reward definitions');
-- Boost settings
SELECT as_user(:'a');
SELECT expect(tries($$UPDATE listing_boost_settings SET free_hours = 24, custom_cents_per_hour = 1$$) = 0, 'administrator cannot change boost settings');
SELECT expect((SELECT count(*) FROM listing_boost_settings) = 1, 'administrator still sees boost settings');
SELECT expect(peek($$SELECT free_hours FROM listing_boost_settings$$) = '4', 'boost settings are untouched');
SELECT as_user(:'m');
SELECT expect(tries($$UPDATE listing_boost_settings SET free_hours = 24$$) = 0, 'member cannot change boost settings');
SELECT as_user(:'o');
SELECT expect(tries($$UPDATE listing_boost_settings SET free_hours = 5$$) = 1, 'website owner changes boost settings');
SELECT as_service();
SELECT expect(peek($$SELECT free_hours FROM listing_boost_settings$$) = '5', 'boost jobs still read the settings');
SELECT as_admin();
DELETE FROM live_streams; UPDATE profiles SET seller_status='approved' WHERE id='00000000-0000-0000-0000-0000000000a2';
UPDATE reward_definitions SET credits = 10; UPDATE listing_boost_settings SET free_hours = 4, custom_cents_per_hour = 100;
