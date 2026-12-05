\set H '''00000000-0000-0000-0000-0000000000b1'''
\set C '''00000000-0000-0000-0000-0000000000b2'''
\set O '''00000000-0000-0000-0000-0000000000b3'''
\set I '''00000000-0000-0000-0000-0000000000b4'''
\set X '''00000000-0000-0000-0000-0000000000b5'''
\set ADM '''00000000-0000-0000-0000-0000000000b6'''
\set PRIV '''30000000-0000-0000-0000-000000000001'''
\set PUB '''30000000-0000-0000-0000-000000000002'''
\set ENDED '''30000000-0000-0000-0000-000000000003'''
SET client_min_messages = notice;
\echo == Host and admitted co-host keep full use of the private show chat ==
SELECT as_user(:H);
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,%L)', :PRIV, :H, 'host private ' || :'RUN'), 'host posts in own private show');
SELECT expect((SELECT count(*) >= 1 FROM chat_messages WHERE stream_id = :PRIV), 'host reads own private show chat');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,%L)', :PUB, :H, 'host public ' || :'RUN'), 'host posts in own public show');
SELECT expect_ok(format('INSERT INTO stream_chat_actions (stream_id,target_user_id,target_username,action,by_user_id) VALUES (%L,%L,''cohost'',''timeout'',%L)', :PRIV, :C, :H), 'host records a chat action in the private show');
SELECT expect((SELECT count(*) >= 1 FROM stream_chat_actions WHERE stream_id = :PRIV), 'host reads private show chat actions');
SELECT as_admin(); DELETE FROM stream_chat_actions WHERE stream_id = :PRIV AND action = 'timeout'; INSERT INTO stream_chat_actions (stream_id,target_user_id,target_username,action,by_user_id) VALUES (:PRIV,:O,'outsider','note',:H);
SELECT as_user(:C);
SELECT expect((SELECT count(*) >= 1 FROM chat_messages WHERE stream_id = :PRIV), 'admitted co-host reads private show chat');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,%L)', :PRIV, :C, 'cohost private ' || :'RUN'), 'admitted co-host posts in private show');
SELECT expect_ok(format('INSERT INTO message_reactions (scope,message_id,user_id,emoji,stream_id) SELECT ''live'', id, %L, %L, stream_id FROM chat_messages WHERE stream_id = %L AND user_id = %L LIMIT 1', :C, 'c' || :'RUN', :PRIV, :H), 'admitted co-host reacts in private show');
SELECT expect((SELECT count(*) >= 1 FROM message_reactions WHERE stream_id = :PRIV), 'admitted co-host reads private show reactions');
\echo == Everyone signed in keeps public show chat ==
SELECT as_user(:O);
SELECT expect((SELECT count(*) >= 1 FROM chat_messages WHERE stream_id = :PUB), 'member reads public show chat');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,%L)', :PUB, :O, 'member public ' || :'RUN'), 'member posts in public show');
SELECT expect_ok(format('INSERT INTO message_reactions (scope,message_id,user_id,emoji,stream_id) SELECT ''live'', id, %L, %L, stream_id FROM chat_messages WHERE stream_id = %L AND user_id = %L LIMIT 1', :O, 'o' || :'RUN', :PUB, :H), 'member reacts in public show');
\echo == Signed-out visitors stay out of every chat (unchanged, as the owner requires) ==
SELECT as_visitor();
SELECT expect_fail(format('SELECT count(*) FROM chat_messages WHERE stream_id = %L', :PUB), 'visitor reading public show chat');
SELECT expect_fail(format('SELECT count(*) FROM chat_messages WHERE stream_id = %L', :PRIV), 'visitor reading private show chat');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,NULL,''x'')', :PUB), 'visitor posting in public show chat');
SELECT as_admin();
