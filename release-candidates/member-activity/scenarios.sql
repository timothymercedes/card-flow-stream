-- Members: 1 public profile, 2 private profile, 3 viewer, 4 earlier switched "online" off, 5 blocks member 1, 6 deactivated, 7 never active.
DO $$ DECLARE k text; k2 text; n int; r record;
BEGIN
 -- Activity: a beat records the device and tells listeners once; a second beat at once changes nothing.
 PERFORM t.be(1,'desk'); PERFORM touch_presence();
 PERFORM t.ok('first beat records one device', (SELECT count(*) FROM member_activity_sessions WHERE user_id = t.m(1)) = 1);
 PERFORM t.ok('first beat tells listeners once', t.rings('beat') = 1);
 PERFORM touch_presence();
 PERFORM t.ok('a repeated beat writes and sends nothing', t.rings('beat') = 1);
 PERFORM t.ok('the earlier last-active record is still kept', (SELECT last_active_at FROM user_messaging_prefs WHERE user_id = t.m(1)) IS NOT NULL);
 -- Defaults.
 PERFORM t.ok('public profile defaults to Everyone', t.sees(3,1));
 PERFORM t.be(3); SELECT * INTO r FROM member_activity(ARRAY[t.m(1)]);
 PERFORM t.ok('a permitted viewer gets the time and the channel', r.beat_at > now() - interval '5 seconds' AND r.topic = t.topic(1));
 PERFORM t.be(2); PERFORM touch_presence();
 PERFORM t.ok('private profile defaults to followers: a stranger gets no row', NOT t.sees(3,2));
 INSERT INTO follows VALUES (t.m(3), t.m(2));
 PERFORM t.ok('private profile: a follower sees it', t.sees(3,2));
 PERFORM t.be(2); PERFORM t.ok('own default reported as not chosen', my_activity_visibility() = '{"value":"followers","chosen":false}'::jsonb);
 -- Choices.
 PERFORM set_activity_visibility('mutual');
 PERFORM t.ok('Mutual Followers: a one-way follower gets no row', NOT t.sees(3,2));
 INSERT INTO follows VALUES (t.m(2), t.m(3));
 PERFORM t.ok('Mutual Followers: both follow each other', t.sees(3,2));
 PERFORM t.be(1); k := t.topic(1); PERFORM set_activity_visibility('nobody');
 PERFORM t.ok('Nobody: no row for others', NOT t.sees(3,1));
 PERFORM t.ok('Nobody: no row even for the member', NOT t.sees(1,1));
 PERFORM t.ok('Nobody keeps the earlier switch in step', (SELECT NOT show_presence FROM user_messaging_prefs WHERE user_id = t.m(1)));
 PERFORM t.ok('a change gives a new channel and tells the old listeners', t.topic(1) <> k AND EXISTS (SELECT 1 FROM realtime.messages WHERE topic = k AND event = 'refresh'));
 PERFORM t.age(1, interval '2 minutes'); n := t.rings('beat'); PERFORM t.be(1,'desk'); PERFORM touch_presence();
 PERFORM t.ok('a hidden member sends nothing to listeners', t.rings('beat') = n);
 PERFORM t.be(3); PERFORM t.ok('the earlier Messages request follows the same rule', NOT EXISTS (SELECT 1 FROM dm_presence(ARRAY[t.m(1)])));
 PERFORM t.be(1); PERFORM set_activity_visibility('everyone');
 PERFORM t.ok('Everyone again: visible and the earlier switch back on', t.sees(3,1) AND (SELECT show_presence FROM user_messaging_prefs WHERE user_id = t.m(1)));
 PERFORM t.be(1); PERFORM t.ok('own choice reported as chosen', my_activity_visibility() = '{"value":"everyone","chosen":true}'::jsonb);
 BEGIN PERFORM set_activity_visibility('friends'); PERFORM t.ok('unknown choice refused', false); EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Choose Everyone%' THEN RAISE; END IF; END;
 PERFORM t.ok('unknown choice refused', true);
 PERFORM t.be(0); BEGIN PERFORM set_activity_visibility('everyone'); RAISE EXCEPTION 'FAILED: signed-out change'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Sign in%' THEN RAISE; END IF; END;
 PERFORM t.ok('signed-out visitor cannot change a setting', true);
 PERFORM t.ok('an earlier "online" switched off is kept as Nobody', NOT t.sees(3,4) AND member_activity_rule(t.m(4)) = 'nobody');
 -- Other protections.
 PERFORM t.be(5); PERFORM touch_presence(); k := t.topic(1); k2 := t.topic(5);
 INSERT INTO user_blocks(blocker_id, blocked_id) VALUES (t.m(5), t.m(1));
 PERFORM t.ok('blocked: neither side sees the other', NOT t.sees(5,1) AND NOT t.sees(1,5) AND t.sees(3,5));
 PERFORM t.ok('a block gives both members new channels', t.topic(1) <> k AND t.topic(5) <> k2);
 PERFORM t.ok('deactivated account: no row', NOT t.sees(3,6));
 PERFORM t.be(3); PERFORM t.ok('never active: a row with no time (offline), no channel', (SELECT beat_at IS NULL AND topic IS NULL FROM member_activity(ARRAY[t.m(7)])));
 PERFORM t.ok('unknown account: no row', NOT EXISTS (SELECT 1 FROM member_activity(ARRAY['99999999-9999-4999-8999-999999999999'::uuid])));
 PERFORM t.be(0); PERFORM t.ok('signed-out visitor gets nothing', NOT EXISTS (SELECT 1 FROM member_activity(ARRAY[t.m(1), t.m(5), t.m(7)])));
 -- Two devices.
 PERFORM t.age(1, interval '50 seconds'); PERFORM t.be(1,'phone'); PERFORM touch_presence();
 PERFORM t.ok('second device recorded separately', (SELECT count(*) FROM member_activity_sessions WHERE user_id = t.m(1)) = 2);
 n := t.rings('out'); PERFORM activity_sign_out();
 PERFORM t.be(3); PERFORM t.ok('phone signs out, computer still active: stays online, nothing sent', t.rings('out') = n AND (SELECT beat_at > now() - interval '150 seconds' FROM member_activity(ARRAY[t.m(1)])));
 PERFORM t.be(1,'desk'); PERFORM activity_sign_out();
 PERFORM t.be(3); PERFORM t.ok('last device signs out: offline at once and listeners told', t.rings('out') = n + 1 AND (SELECT beat_at IS NULL FROM member_activity(ARRAY[t.m(1)])));
 -- Expiry: staying signed in is not activity.
 PERFORM t.be(1,'desk'); PERFORM touch_presence(); PERFORM t.age(1, interval '20 minutes');
 PERFORM t.be(3); PERFORM t.ok('no beat for 20 minutes: the time shown is 20 minutes old', (SELECT beat_at < now() - interval '15 minutes' FROM member_activity(ARRAY[t.m(1)])));
 PERFORM t.ok('and the earlier Messages request says not online', (SELECT NOT online FROM dm_presence(ARRAY[t.m(1)])));
 n := t.rings('beat'); PERFORM t.be(1,'desk'); PERFORM touch_presence();
 PERFORM t.ok('coming back tells listeners at once', t.rings('beat') = n + 1);
 UPDATE member_activity_sessions SET last_beat_at = now() - interval '2 days' WHERE user_id = t.m(1) AND session_id = 'desk';
 PERFORM t.be(1,'tablet'); PERFORM touch_presence();
 PERFORM t.ok('devices unused for a day are forgotten', (SELECT count(*) FROM member_activity_sessions WHERE user_id = t.m(1)) = 1);
 -- Unfollow.
 k := t.topic(2); DELETE FROM follows WHERE follower_id = t.m(3) AND followee_id = t.m(2);
 PERFORM t.ok('unfollow ends access and gives a new channel', NOT t.sees(3,2) AND t.topic(2) <> k);
 -- A profile turned private, or a deactivated account, ends earlier permissions too (member 7 never chose a setting).
 PERFORM t.be(7); PERFORM touch_presence(); k := t.topic(7);
 PERFORM t.ok('public profile without a choice is visible to a stranger', t.sees(3,7));
 INSERT INTO personal_social_identities VALUES (t.m(7), 'followers');
 PERFORM t.ok('profile turned private: the stranger loses access and the channel is replaced', NOT t.sees(3,7) AND t.topic(7) <> k);
 k := t.topic(7); UPDATE personal_social_identities SET audience = 'public' WHERE user_id = t.m(7);
 PERFORM t.ok('profile made public again: visible, on a new channel', t.sees(3,7) AND t.topic(7) <> k);
 k := t.topic(7); INSERT INTO account_deactivations VALUES (t.m(7));
 PERFORM t.ok('deactivation: no row and the channel is replaced', NOT t.sees(3,7) AND t.topic(7) <> k);
 DELETE FROM account_deactivations WHERE user_id = t.m(7);
 -- Public LIVE badge, separate from the activity setting.
 n := t.rings('changed');
 INSERT INTO live_streams(id, seller_id, status) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', t.m(1), 'scheduled');
 PERFORM t.ok('a scheduled show sends nothing', t.rings('changed') = n);
 UPDATE live_streams SET status = 'live' WHERE seller_id = t.m(1);
 PERFORM t.ok('a public show starting tells the shared channel', t.rings('changed') = n + 1 AND (SELECT NOT private AND topic = 'live-now' FROM realtime.messages WHERE event = 'changed' ORDER BY id DESC LIMIT 1));
 PERFORM t.be(1); PERFORM set_activity_visibility('nobody'); PERFORM t.be(0);
 PERFORM t.ok('LIVE badge shows to visitors even when activity is hidden', (SELECT show_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' FROM member_live_now(ARRAY[t.m(1)])));
 PERFORM t.be(5); PERFORM t.ok('LIVE badge is not shown across a block', NOT EXISTS (SELECT 1 FROM member_live_now(ARRAY[t.m(1)])));
 INSERT INTO live_streams(seller_id, status, is_private) VALUES (t.m(2), 'live', true);
 PERFORM t.be(3); PERFORM t.ok('a private show sends nothing and shows no badge', t.rings('changed') = n + 1 AND NOT EXISTS (SELECT 1 FROM member_live_now(ARRAY[t.m(2)])));
 UPDATE live_streams SET status = 'ended' WHERE seller_id = t.m(1);
 PERFORM t.ok('the show ending removes the badge and tells the channel', t.rings('changed') = n + 2 AND NOT EXISTS (SELECT 1 FROM member_live_now(ARRAY[t.m(1)])));
 PERFORM t.be(1); PERFORM set_activity_visibility('everyone');
 -- Permissions.
 PERFORM t.ok('visitors cannot call member reads; nobody can call the internal steps',
   NOT has_function_privilege('anon','member_activity(uuid[])','execute') AND NOT has_function_privilege('anon','set_activity_visibility(text)','execute')
   AND NOT has_function_privilege('authenticated','member_activity_visible(uuid,uuid)','execute') AND NOT has_function_privilege('authenticated','member_activity_rotate(uuid)','execute')
   AND NOT has_function_privilege('authenticated','member_activity_ring(uuid,text,jsonb)','execute') AND has_function_privilege('anon','member_live_now(uuid[])','execute'));
 PERFORM t.ok('browsers cannot read or write the two record tables',
   NOT has_table_privilege('authenticated','member_activity_settings','select') AND NOT has_table_privilege('authenticated','member_activity_sessions','select')
   AND NOT has_table_privilege('authenticated','member_activity_settings','update') AND NOT has_table_privilege('anon','member_activity_sessions','insert'));
END $$;
