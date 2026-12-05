SET client_min_messages = notice;
\echo == The gap, shown without the fix ==
SELECT as_user('00000000-0000-0000-0000-0000000000b3');
SELECT expect((SELECT count(*) >= 1 FROM chat_messages WHERE stream_id = '30000000-0000-0000-0000-000000000001'), 'GAP CONFIRMED: outsider reads private show chat');
SELECT expect_ok($$INSERT INTO chat_messages (stream_id,user_id,content) VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b3','gap post')$$, 'GAP CONFIRMED: outsider posts in private show chat');
SELECT as_admin(); DELETE FROM chat_messages WHERE content = 'gap post';
