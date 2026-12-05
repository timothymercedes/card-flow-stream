\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''
\set E '''00000000-0000-0000-0000-00000000000e'''
\set F '''00000000-0000-0000-0000-00000000000f'''
\set H '''00000000-0000-0000-0000-0000000000a1'''
\set M '''00000000-0000-0000-0000-0000000000a2'''
\set N '''00000000-0000-0000-0000-0000000000a3'''
\set V '''00000000-0000-0000-0000-0000000000a4'''
\set S1 '''10000000-0000-0000-0000-000000000001'''
\set S2 '''10000000-0000-0000-0000-000000000002'''
\set O1 '''20000000-0000-0000-0000-000000000001'''
SET client_min_messages = notice;
INSERT INTO profiles (id, username) VALUES (:A,'alice'),(:B,'bob'),(:C,'carol'),(:D,'staffdan'),(:E,'erin'),(:F,'frank'),(:H,'host'),(:M,'mod'),(:V,'viewer');
INSERT INTO profiles (id, username, created_at) VALUES (:N,'newbie', now());
INSERT INTO user_roles VALUES (:D,'admin');
INSERT INTO live_streams VALUES (:S1, :H, 0), (:S2, :H, 0);
INSERT INTO stream_moderators VALUES (:S1, :M);
INSERT INTO orders VALUES (:O1, :E, :F);

\echo == Private messages: requests and blocks ==
SELECT as_user(:A);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, sender_username, recipient_id, content) VALUES (%L,%L,%L,%L)', :A, 'someone_else', :B, 'hello bob'), 'first message creates the request');
SELECT expect((SELECT sender_username = 'alice' FROM direct_messages LIMIT 1), 'sender name is forced to the real username');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :B, :A, 'spoof'), 'sending as another person');
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content) SELECT %L,%L, ''m'' || g FROM generate_series(2,5) g', :A, :B), 'up to 5 messages while the request is pending');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :A, :B, 'sixth'), 'sixth message before acceptance');
SELECT as_user(:B);
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :B, :A, 'hi'), 'replying before accepting the request');
SELECT as_admin();
SELECT expect((SELECT count(*) = 1 FROM message_requests WHERE sender_id = :A AND recipient_id = :B AND status = 'pending'), 'exactly one pending request was created');
UPDATE message_requests SET status = 'accepted' WHERE sender_id = :A AND recipient_id = :B;
SELECT as_user(:B);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :B, :A, 'hi alice'), 'messages flow after acceptance');
SELECT as_admin(); INSERT INTO message_requests (sender_id, sender_username, recipient_id, status) VALUES (:C,'carol',:B,'accepted'), (:C,'carol',:A,'declined');
INSERT INTO user_blocks VALUES (:B, :C);
SELECT as_user(:C);
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :C, :B, 'let me in'), 'blocked person messaging the blocker');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,%L,''attachment'',%L)', :C, :B, 'Photo', '{"path":"00000000-0000-0000-0000-00000000000c/abcdefgh.jpg","mime":"image/jpeg","size":1000}'), 'blocked person sending an attachment');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :C, :A, 'hi'), 'messaging after a declined request');
SELECT as_user(:B);
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :B, :C, 'x'), 'blocker messaging the blocked person');
SELECT as_user(:E);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content, context_type, context_id) VALUES (%L,%L,%L,''order'',%L)', :E, :F, 'about my order', :O1), 'buyer and seller of an order can talk, linked to the order');
SELECT expect((SELECT count(*) = 0 FROM message_requests WHERE sender_id = :E), 'no request needed between order parties');
SELECT as_user(:A);
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, context_type, context_id) VALUES (%L,%L,%L,''order'',%L)', :A, :B, 'fake', :O1), 'linking someone else''s order');

\echo == Private messages: integrity, edit, unsend, evidence ==
SELECT as_user(:B);
SELECT expect_fail(format('UPDATE direct_messages SET content = ''tampered'' WHERE recipient_id = %L', :B), 'recipient rewriting a received message');
SELECT expect_ok(format('UPDATE direct_messages SET read = true WHERE recipient_id = %L AND content = ''hello bob''', :B), 'recipient marking a message read (old app path)');
SELECT expect((SELECT read AND read_at IS NOT NULL FROM direct_messages WHERE content = 'hello bob'), 'read time recorded when both keep receipts on');
SELECT expect_fail(format('SELECT dm_edit((SELECT id FROM direct_messages WHERE content = ''hello bob''), ''hacked'')'), 'recipient editing the sender''s message');
SELECT as_user(:A);
SELECT expect_ok('SELECT dm_edit((SELECT id FROM direct_messages WHERE content = ''hello bob''), ''hello bob!'')', 'sender editing within 15 minutes');
SELECT expect_fail('INSERT INTO message_evidence (scope, message_id, event) VALUES (''dm'', gen_random_uuid(), ''edited'')', 'member writing evidence directly');
SELECT expect_fail('SELECT count(*) FROM message_evidence', 'member reading evidence');
SELECT as_admin();
SELECT expect((SELECT prev_content = 'hello bob' AND event = 'edited' FROM message_evidence WHERE scope = 'dm'), 'original text kept in evidence after edit');
UPDATE direct_messages SET created_at = now() - interval '16 minutes' WHERE content = 'm2';
SELECT as_user(:A);
SELECT expect_fail('SELECT dm_edit((SELECT id FROM direct_messages WHERE content = ''m2''), ''late'')', 'editing after 15 minutes');
SELECT expect_ok('SELECT dm_unsend((SELECT id FROM direct_messages WHERE content = ''hello bob!''))', 'sender unsending');
SELECT as_user(:B);
SELECT expect((SELECT count(*) = 0 FROM direct_messages WHERE content LIKE 'hello bob%'), 'unsent text is gone from the conversation');
SELECT expect((SELECT count(*) = 1 FROM direct_messages WHERE deleted_at IS NOT NULL AND content = ''), 'unsent message leaves only an empty marker');
SELECT as_admin();
SELECT expect((SELECT prev_content = 'hello bob!' FROM message_evidence WHERE event = 'unsent'), 'unsent text kept in evidence');
SELECT expect((SELECT count(*) = 2 FROM message_evidence WHERE scope = 'dm'), 'both revisions recorded');
SELECT expect_fail('UPDATE message_evidence SET prev_content = ''x''', 'changing evidence, even as the database owner');
SELECT expect_fail('DELETE FROM message_evidence', 'deleting evidence inside its retention period');
SELECT expect_fail('TRUNCATE message_evidence', 'truncating evidence');
SELECT expect(purge_expired_message_evidence() = 0, 'retention purge removes nothing that is still in date');

\echo == Private messages: attachments, spam, safety flags ==
SELECT as_user(:A);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''Photo'',''attachment'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000a/abcdefgh.jpg","mime":"image/jpeg","size":2048,"name":"a.jpg"}'), 'photo from own folder');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''Photo'',''attachment'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000b/abcdefgh.jpg","mime":"image/jpeg","size":2048}'), 'attachment pointing at another person''s folder');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''File'',''attachment'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000a/abcdefgh.exe","mime":"application/x-msdownload","size":2048}'), 'executable attachment');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''Photo'',''attachment'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000a/abcdefgh.jpg","mime":"image/jpeg","size":20000000}'), 'oversized photo');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''Voice'',''voice'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000a/abcdefgh.webm","mime":"audio/webm","size":2048,"duration":300}'), 'voice message over 2 minutes');
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content, kind, attachment) VALUES (%L,%L,''Voice'',''voice'',%L)', :A, :B, '{"path":"00000000-0000-0000-0000-00000000000a/abcdefgh.webm","mime":"audio/webm","size":2048,"duration":12.5}'), 'voice message');
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,''pay me on venmo instead''), (%L,%L,''see http://evil.example/x''), (%L,%L,''see https://pullbidlive.com/market/1'')', :A, :B, :A, :B, :A, :B), 'messages with links are delivered');
SELECT expect((SELECT safety_flag = 'off_platform' FROM direct_messages WHERE content LIKE 'pay me%'), 'off-platform payment wording is flagged');
SELECT expect((SELECT safety_flag = 'link' FROM direct_messages WHERE content LIKE '%evil.example%'), 'outside link is flagged');
SELECT expect((SELECT safety_flag IS NULL FROM direct_messages WHERE content LIKE '%pullbidlive.com%'), 'PullBid Live link is not flagged');
SELECT as_admin(); INSERT INTO message_requests (sender_id, sender_username, recipient_id, status) VALUES (:V,'viewer',:A,'accepted'),(:V,'viewer',:B,'accepted'),(:V,'viewer',:E,'accepted'),(:V,'viewer',:F,'accepted'),(:N,'newbie',:A,'accepted');
SELECT as_user(:V);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L),(%L,%L,%L),(%L,%L,%L)', :V,:A,'buy my cheap cards now', :V,:B,'buy my cheap cards now', :V,:E,'buy my cheap cards now'), 'same text to three people');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :V,:F,'buy my cheap cards now'), 'same text to a fourth person (spam)');
SELECT as_user(:N);
SELECT expect_ok(format('INSERT INTO direct_messages (sender_id, recipient_id, content) SELECT %L,%L, ''note '' || g FROM generate_series(1,20) g', :N, :A), 'new account sends 20 messages');
SELECT expect_fail(format('INSERT INTO direct_messages (sender_id, recipient_id, content) VALUES (%L,%L,%L)', :N, :A, 'note 21'), 'new account 21st message in an hour');

\echo == Read receipts and presence privacy ==
SELECT as_user(:A); INSERT INTO user_messaging_prefs (user_id, read_receipts) VALUES (:A, false);
SELECT expect_ok(format('SELECT dm_mark_read(%L)', :B), 'marking a conversation read with receipts off');
SELECT expect((SELECT count(*) = 0 FROM direct_messages WHERE recipient_id = :A AND sender_id = :B AND read), 'sender does not see "read" when the reader turned receipts off');
SELECT expect((SELECT last_read_at IS NOT NULL FROM dm_conversation_settings WHERE user_id = :A AND other_id = :B), 'reader''s own unread marker still moves');
SELECT expect((SELECT count(*) > 0 FROM direct_messages WHERE recipient_id = :A AND sender_id = :B AND delivered_at IS NOT NULL), 'delivered status recorded');
UPDATE user_messaging_prefs SET read_receipts = true WHERE user_id = :A;
SELECT dm_mark_read(:B);
SELECT expect((SELECT count(*) > 0 FROM direct_messages WHERE recipient_id = :A AND sender_id = :B AND read AND read_at IS NOT NULL), 'read shown once both keep receipts on');
SELECT as_user(:B); SELECT touch_presence();
SELECT as_user(:A); SELECT expect((SELECT online FROM dm_presence(ARRAY[:B::uuid])), 'accepted contact sees online status');
SELECT as_user(:E); SELECT expect((SELECT count(*) = 0 FROM dm_presence(ARRAY[:B::uuid])), 'stranger does not see online status');
SELECT as_user(:C); SELECT expect((SELECT count(*) = 0 FROM dm_presence(ARRAY[:B::uuid])), 'blocked person does not see online status');
SELECT as_user(:B); UPDATE user_messaging_prefs SET show_presence = false WHERE user_id = :B;
SELECT as_user(:A); SELECT expect((SELECT count(*) = 0 FROM dm_presence(ARRAY[:B::uuid])), 'status hidden when the person turns it off');
UPDATE user_messaging_prefs SET show_presence = true WHERE user_id = :B;
SELECT as_user(:B); SELECT expect((SELECT NOT show_presence FROM user_messaging_prefs WHERE user_id = :B), 'another person cannot change your privacy setting');

\echo == Reactions ==
SELECT as_user(:B);
SELECT expect_ok(format('INSERT INTO message_reactions (scope, message_id, user_id, emoji) SELECT ''dm'', id, %L, ''👍'' FROM direct_messages WHERE content = ''m3''', :B), 'participant reacting');
SELECT expect_fail(format('INSERT INTO message_reactions (scope, message_id, user_id, emoji) SELECT ''dm'', id, %L, ''👍'' FROM direct_messages WHERE deleted_at IS NOT NULL', :B), 'reacting to an unsent message');
SELECT as_admin();
SELECT expect_fail(format('SELECT as_user(%L); INSERT INTO message_reactions (scope, message_id, user_id, emoji) VALUES (''dm'', %L, %L, ''👍'')', :E, (SELECT id FROM direct_messages WHERE content = 'm3'), :E), 'outsider reacting to a private message');
SELECT as_user(:E); SELECT expect((SELECT count(*) = 0 FROM message_reactions WHERE scope = 'dm'), 'outsider cannot see private reactions');

\echo == Live chat: mute, ban, slow mode, replies, photos ==
SELECT as_user(:V);
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, username, content, pinned_at, deleted_at) VALUES (%L,%L,''x'',''first comment'', now(), now())', :S1, :V), 'viewer comment');
SELECT expect((SELECT pinned_at IS NULL AND deleted_at IS NULL AND username = 'viewer' FROM chat_messages WHERE content = 'first comment'), 'viewer cannot pre-pin, pre-delete or impersonate');
SELECT as_user(:M);
SELECT expect_ok(format('INSERT INTO stream_chat_actions (stream_id, target_user_id, target_username, action, by_user_id) VALUES (%L,%L,''viewer'',''mute'',%L)', :S1, :V, :M), 'moderator mutes viewer');
SELECT as_user(:V);
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''still here'')', :S1, :V), 'muted viewer posting');
SELECT expect_fail(format('INSERT INTO message_reactions (scope, message_id, user_id, emoji, stream_id) SELECT ''live'', id, %L, ''🔥'', stream_id FROM chat_messages WHERE content = ''first comment''', :V), 'muted viewer reacting');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''other show'')', :S2, :V), 'mute applies only to that show');
SELECT as_user(:M); INSERT INTO stream_chat_actions (stream_id, target_user_id, action, by_user_id) VALUES (:S1, :V, 'unmute', :M);
SELECT as_user(:V); SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''back again'')', :S1, :V), 'posting after unmute');
SELECT as_user(:M); INSERT INTO stream_chat_actions (stream_id, target_user_id, action, by_user_id, expires_at) VALUES (:S1, :V, 'timeout', :M, now() + interval '5 minutes');
SELECT as_user(:V); SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''during timeout'')', :S1, :V), 'posting during a timeout');
SELECT as_user(:M); INSERT INTO stream_chat_actions (stream_id, target_user_id, action, by_user_id, expires_at) VALUES (:S1, :V, 'timeout', :M, now() - interval '1 second');
SELECT as_user(:V); SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''after timeout'')', :S1, :V), 'posting after the timeout ends');
SELECT as_user(:M); INSERT INTO stream_chat_actions (stream_id, target_user_id, action, by_user_id) VALUES (:S1, :V, 'ban', :M);
SELECT as_user(:V); SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''banned'')', :S1, :V), 'banned viewer posting');
SELECT expect_fail(format('INSERT INTO stream_chat_actions (stream_id, target_user_id, action, by_user_id) VALUES (%L,%L,''unban'',%L)', :S1, :V, :V), 'viewer unbanning themselves');
SELECT as_admin(); UPDATE live_streams SET chat_slow_mode_sec = 30 WHERE id = :S2;
SELECT as_user(:A);
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''👋 @alice has joined the live'')', :S2, :A), 'join line');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''slow one'')', :S2, :A), 'first comment in slow mode');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content) VALUES (%L,%L,''slow two'')', :S2, :A), 'second comment inside the slow-mode window');
SELECT as_user(:H);
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content, is_announcement) VALUES (%L,%L,''host one'', true), (%L,%L,''host two'', false)', :S2, :H, :S2, :H), 'host is exempt from slow mode and can announce');
SELECT as_admin(); UPDATE live_streams SET chat_slow_mode_sec = 0 WHERE id = :S2; INSERT INTO user_blocks VALUES (:A, :E);
SELECT as_user(:E);
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content, reply_to_id) SELECT %L,%L,''@alice hey'', id FROM chat_messages WHERE content = ''slow one''', :S2, :E), 'replying to someone who blocked you');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content, reply_to_id) SELECT %L,%L,''cross'', id FROM chat_messages WHERE content = ''slow one''', :S1, :E), 'replying across shows');
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content, reply_to_id) SELECT %L,%L,''nice'', id FROM chat_messages WHERE content = ''host two''', :S2, :E), 'ordinary reply');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content, image_path) VALUES (%L,%L,''pic'',%L)', :S2, :E, 'live/10000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-00000000000e/abcdefgh.jpg'), 'photo while the host has photos off');
SELECT expect_fail(format('INSERT INTO stream_chat_settings (stream_id, photos_enabled, updated_by) VALUES (%L, true, %L)', :S2, :E), 'viewer turning on photo sharing');
SELECT as_user(:H); SELECT expect_ok(format('INSERT INTO stream_chat_settings (stream_id, photos_enabled, updated_by) VALUES (%L, true, %L)', :S2, :H), 'host turning on photo sharing');
SELECT as_user(:E);
SELECT expect_ok(format('INSERT INTO chat_messages (stream_id, user_id, content, image_path) VALUES (%L,%L,''pic'',%L)', :S2, :E, 'live/10000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-00000000000e/abcdefgh.jpg'), 'photo once the host allows it');
SELECT expect_fail(format('INSERT INTO chat_messages (stream_id, user_id, content, image_path) VALUES (%L,%L,''pic2'',%L)', :S2, :E, 'live/10000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-00000000000a/abcdefgh.jpg'), 'photo from another person''s folder');

\echo == Live chat: pin, remove, report, log ==
SELECT expect_fail('SELECT chat_pin_message((SELECT id FROM chat_messages WHERE content = ''nice''), true)', 'viewer pinning');
SELECT expect_fail('SELECT chat_remove_message((SELECT id FROM chat_messages WHERE content = ''host two''))', 'viewer removing someone else''s comment');
UPDATE chat_messages SET content = 'rewritten' WHERE content = 'nice';
SELECT expect((SELECT count(*) = 1 FROM chat_messages WHERE content = 'nice'), 'viewer cannot rewrite a comment directly');
SELECT expect_ok('SELECT report_message(''live'', (SELECT id FROM chat_messages WHERE content = ''host two''), ''spam'', ''this is an unwanted advert'')', 'viewer reporting a comment');
SELECT expect_fail('SELECT report_message(''live'', (SELECT id FROM chat_messages WHERE content = ''nice''), ''spam'', ''reporting my own comment'')', 'reporting your own comment');
SELECT expect_fail(format('SELECT * FROM stream_moderation_log(%L)', :S2), 'viewer opening the moderation log');
SELECT expect_ok('SELECT chat_remove_message((SELECT id FROM chat_messages WHERE content = ''pic''))', 'author removing own comment');
SELECT as_user(:H);
SELECT expect_ok('SELECT chat_pin_message((SELECT id FROM chat_messages WHERE content = ''host one''), true)', 'host pinning');
SELECT expect_ok('SELECT chat_pin_message((SELECT id FROM chat_messages WHERE content = ''host two''), true)', 'host pinning a second comment');
SELECT expect((SELECT count(*) = 1 FROM chat_messages WHERE stream_id = :S2 AND pinned_at IS NOT NULL), 'only one comment is pinned at a time');
SELECT expect_ok('SELECT chat_remove_message((SELECT id FROM chat_messages WHERE content = ''nice''), ''rude'')', 'host removing a comment');
SELECT expect((SELECT count(*) = 0 FROM chat_messages WHERE content IN ('nice','pic')), 'removed comments no longer show their text');
SELECT expect((SELECT count(*) >= 4 AND bool_and(actor_username IS NULL OR kind <> 'comment_reported') FROM stream_moderation_log(:S2)), 'host sees the log without the reporter''s name');
SELECT as_admin();
SELECT expect((SELECT prev_content = 'nice' AND reason = 'rude' FROM message_evidence WHERE event = 'removed'), 'removed comment kept in evidence with reason');
SELECT expect((SELECT prev_content = 'pic' AND prev_attachment IS NOT NULL FROM message_evidence WHERE scope = 'live' AND event = 'unsent'), 'self-removed photo comment kept in evidence');
SELECT expect((SELECT count(*) = 1 FROM user_reports WHERE target_type = 'message') AND (SELECT prev_content = 'host two' FROM message_evidence WHERE event = 'reported'), 'report stored with a copy of the comment');
UPDATE message_evidence SET retain_until = now() - interval '1 day' WHERE event = 'pinned';
UPDATE message_evidence SET legal_hold = true WHERE event = 'removed';
UPDATE message_evidence SET retain_until = now() - interval '1 day' WHERE event = 'removed';
SELECT expect(purge_expired_message_evidence() = 2, 'purge removes only expired evidence that is not on hold');
SELECT expect((SELECT count(*) = 1 FROM message_evidence WHERE event = 'removed'), 'evidence on hold survives the purge');

\echo == Attachment storage ==
SELECT as_user(:A);
SELECT expect_ok(format('INSERT INTO storage.objects (bucket_id, name) VALUES (''message-attachments'', %L)', '00000000-0000-0000-0000-00000000000a/abcdefgh.jpg'), 'upload into own folder');
SELECT expect_fail(format('INSERT INTO storage.objects (bucket_id, name) VALUES (''message-attachments'', %L)', '00000000-0000-0000-0000-00000000000b/abcdefgh.jpg'), 'upload into another person''s folder');
SELECT expect((SELECT count(*) = 0 FROM storage.objects), 'members cannot read stored attachments directly');
SELECT as_admin();
\echo ALL SCENARIOS PASSED
