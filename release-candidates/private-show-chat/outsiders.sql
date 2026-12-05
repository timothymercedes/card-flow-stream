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
\echo == People outside the private show ==
SELECT as_admin(); SELECT set_config('request.jwt.claim.sub', :H, false); INSERT INTO chat_messages (stream_id,user_id,content) VALUES (:ENDED,:H,'ended private'); SELECT as_admin();
SELECT as_user(:O);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :PRIV), 'outsider sees no private show comments');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,''sneak'')', :PRIV, :O), 'outsider posting in the private show');
SELECT expect((SELECT count(*) = 0 FROM message_reactions WHERE stream_id = :PRIV), 'outsider sees no private show reactions');
SELECT expect((SELECT count(*) = 0 FROM stream_chat_actions WHERE stream_id = :PRIV), 'outsider sees no private show chat actions');
SELECT as_admin(); CREATE TEMP TABLE IF NOT EXISTS _m AS SELECT id FROM chat_messages WHERE stream_id = '30000000-0000-0000-0000-000000000001' AND user_id = '00000000-0000-0000-0000-0000000000b1' LIMIT 1; GRANT SELECT ON _m TO PUBLIC;
SELECT as_user(:O);
SELECT expect_fail(format('INSERT INTO message_reactions (scope,message_id,user_id,emoji,stream_id) SELECT ''live'', id, %L, ''x'', %L FROM _m', :O, :PRIV), 'outsider reacting to a private show comment by its id');
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :ENDED), 'outsider sees nothing from an ended private show');
SELECT as_user(:I);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :PRIV), 'invited-but-not-accepted member sees nothing');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,''sneak'')', :PRIV, :I), 'invited-but-not-accepted member posting');
SELECT as_user(:ADM);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :PRIV), 'platform staff do not browse private show chat (same as the show itself)');
SELECT as_user(:X);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :PUB), 'member blocked by the host sees no chat on the host''s public show');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,''hi'')', :PUB, :X), 'member blocked by the host posting on the host''s public show');
\echo == After the private show ends ==
SELECT as_user(:H);
SELECT expect((SELECT count(*) >= 1 FROM chat_messages WHERE stream_id = :ENDED), 'host still reads the ended private show chat');
SELECT as_user(:C);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :ENDED), 'co-host no longer reads the ended private show chat');
SELECT as_admin(); UPDATE stream_collab_invites SET status = 'withdrawn' WHERE stream_id = :PRIV AND invitee_id = :C;
SELECT as_user(:C);
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE stream_id = :PRIV), 'co-host loses the chat the moment the invitation is withdrawn');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id,user_id,content) VALUES (%L,%L,''still here'')', :PRIV, :C), 'removed co-host posting');
SELECT as_admin(); UPDATE stream_collab_invites SET status = 'accepted' WHERE stream_id = :PRIV AND invitee_id = :C; DROP TABLE _m;
