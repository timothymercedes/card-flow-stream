\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
\set D '00000000-0000-0000-0000-00000000000d'
\set E '00000000-0000-0000-0000-00000000000e'
\set F '00000000-0000-0000-0000-00000000000f'
\set N '00000000-0000-0000-0000-000000000008'
\set X '00000000-0000-0000-0000-000000000009'
\set G '99999999-0000-0000-0000-000000000001'
CREATE FUNCTION public.chk(_name text, _ok boolean) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.t_results(name, ok) VALUES (_name, COALESCE(_ok, false)) $$;
-- Lets later calls start: as if earlier unanswered calls were made long ago and every cooldown has run out.
CREATE FUNCTION public.fresh() RETURNS void LANGUAGE sql AS $$
  UPDATE public.private_calls SET created_at = created_at - interval '1 day' WHERE status = 'ended';
  DELETE FROM public.private_call_cooldowns $$;

-- Who may touch what
SELECT t('a visitor cannot use calling', 'anon', null, 'SELECT private_call_status()::text', 'ERROR: permission denied%');
SELECT t('a member cannot read the calling settings table', 'authenticated', :'C', 'SELECT count(*)::text FROM private_call_settings', 'ERROR: permission denied%');
SELECT t('a member cannot create a call record directly', 'authenticated', :'C', $$INSERT INTO private_calls(created_by, kind, max_minutes, cooldown_minutes, max_participants) VALUES ('00000000-0000-0000-0000-00000000000c','video',600,0,50) RETURNING 'in'$$, 'ERROR: permission denied%');
SELECT t('a member cannot run the internal closing step', 'authenticated', :'C', $$SELECT _private_call_settle(gen_random_uuid())::text$$, 'ERROR: permission denied%');
SELECT t('a member cannot clear a cooldown', 'authenticated', :'C', 'DELETE FROM private_call_cooldowns RETURNING 1', 'ERROR: permission denied%');
SELECT t('a member sees calling as available with the approved limits', 'authenticated', :'C', 'SELECT private_call_status()::text', '%"enabled": true%"max_minutes": 10%"ring_seconds": 45%"cooldown_minutes": 240%"max_participants": 8%');

-- Starting a call
SELECT t('an unverified member cannot start a call', 'authenticated', :'X', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'C'), 'ERROR: Only verified members can make calls%');
SELECT t('a member with no connection to someone cannot call them', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), 'ERROR: This member cannot be called right now%');
SELECT t('an unverified member cannot be called', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'X'), 'ERROR: This member cannot be called right now%');
INSERT INTO public.follows(follower_id, followee_id) VALUES (:'C', :'D'), (:'D', :'C'), (:'E', :'D'), (:'D', :'E'), (:'C', :'E'), (:'E', :'C'), (:'C', :'F'), (:'F', :'C');
SELECT t('a call needs one person or one group, not both', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, %L)::text', 'voice', :'D', :'G'), 'ERROR: Choose one person or one group%');
SELECT t('mutual followers can call each other', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), '%"call_id"%');
SELECT id AS k1 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
SELECT t('the person called sees it ringing with the caller''s name', 'authenticated', :'D', 'SELECT private_call_status()::text', '%"my_status": "ringing"%"caller_username": "Member_c"%');
SELECT t('the caller cannot start a second call at the same time', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'E'), 'ERROR: You are already in a call%');
SELECT t('someone already ringing is reported as on another call', 'authenticated', :'E', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), 'ERROR: This member is on another call%');
SELECT t('someone outside the call cannot answer it', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k1'), 'ERROR: Call not found%');
SELECT t('someone outside the call cannot see who is in it', 'authenticated', :'E', format('SELECT count(*)::text FROM private_call_participants WHERE call_id = %L', :'k1'), '0');
SELECT t('someone outside the call cannot see the call', 'authenticated', :'E', format('SELECT count(*)::text FROM private_calls WHERE id = %L', :'k1'), '0');
SELECT t('someone outside the call cannot keep it alive or read its state', 'authenticated', :'E', format('SELECT private_call_heartbeat(%L)::text', :'k1'), 'ERROR: Call not found%');
SELECT t('the person called sees both people', 'authenticated', :'D', format('SELECT count(*)::text FROM private_call_participants WHERE call_id = %L', :'k1'), '2');
SELECT chk('no cooldown starts while a call is only ringing', (SELECT count(*) = 0 FROM public.private_call_cooldowns));
SELECT t('answering connects the call', 'authenticated', :'D', format('SELECT private_call_answer(%L, true)::text', :'k1'), '%"status": "active"%"my_status": "joined"%');
SELECT chk('the ten minutes start when the first person answers', (SELECT ends_at - connected_at = interval '10 minutes' AND connected_at > created_at - interval '1 second' FROM public.private_calls WHERE id = :'k1'));
SELECT ends_at AS end1 FROM public.private_calls WHERE id = :'k1' \gset

-- During a call
SELECT t('a voice call refuses a camera', 'authenticated', :'D', format('SELECT private_call_publish(%L, %L, %L, %L, true, true)::text', :'k1', 'sess-d', 'a1', 'v1'), 'ERROR: Video needs the other person''s agreement first%');
SELECT t('a person in the call shares their sound', 'authenticated', :'D', format('SELECT private_call_publish(%L, %L, %L, NULL, true, false)::text', :'k1', 'sess-d', 'a1'), '%"status": "active"%');
SELECT t('malformed connection details are refused', 'authenticated', :'D', format('SELECT private_call_publish(%L, %L, %L, NULL, true, false)::text', :'k1', 'bad session/../x', 'a1'), 'ERROR: Invalid connection details%');
SELECT t('someone outside the call cannot share sound into it', 'authenticated', :'E', format('SELECT private_call_publish(%L, %L, %L, NULL, true, false)::text', :'k1', 'sess-e', 'a9'), 'ERROR: This call has ended%');
SELECT t('one person asks to switch to video', 'authenticated', :'C', format('SELECT private_call_request_video(%L)::text', :'k1'), '%"video_requested_by": "00000000-0000-0000-0000-00000000000c"%');
SELECT t('the person asking cannot agree for the other', 'authenticated', :'C', format('SELECT private_call_answer_video(%L, true)::text', :'k1'), 'ERROR: There is no video request to answer%');
SELECT t('the call stays voice until the other person agrees', 'authenticated', :'C', format('SELECT private_call_publish(%L, %L, %L, %L, true, true)::text', :'k1', 'sess-c', 'a2', 'v2'), 'ERROR: Video needs%');
SELECT t('the other person agrees and it becomes a video call', 'authenticated', :'D', format('SELECT private_call_answer_video(%L, true)::text', :'k1'), '%"kind": "video"%');
SELECT t('a camera is now accepted', 'authenticated', :'C', format('SELECT private_call_publish(%L, %L, %L, %L, true, true)::text', :'k1', 'sess-c', 'a2', 'v2'), '%"kind": "video"%');
SELECT t('changing device (a new connection) is accepted', 'authenticated', :'C', format('SELECT private_call_publish(%L, %L, %L, %L, true, true)::text', :'k1', 'sess-c2', 'a3', 'v3'), '%"status": "active"%');
SELECT chk('switching to video and changing device did not restart the ten minutes', (SELECT ends_at = :'end1'::timestamptz FROM public.private_calls WHERE id = :'k1'));
UPDATE public.private_call_settings SET max_minutes = 60, max_participants = 2 WHERE id;
SELECT chk('a settings change does not alter a call already under way', (SELECT max_minutes = 10 AND max_participants = 8 AND ends_at = :'end1'::timestamptz FROM public.private_calls WHERE id = :'k1'));
UPDATE public.private_call_settings SET max_minutes = 10, max_participants = 8 WHERE id;

-- Adding people
SELECT t('someone in the call adds a person they are connected to', 'authenticated', :'C', format('SELECT private_call_invite(%L, %L)::text', :'k1', :'E'), '%invited%');
SELECT t('someone outside the call cannot add people', 'authenticated', :'F', format('SELECT private_call_invite(%L, %L)::text', :'k1', :'E'), 'ERROR: Only people in this call can invite others%');
SELECT t('the added person joins', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k1'), '%"my_status": "joined"%');
SELECT chk('adding a person did not restart the ten minutes', (SELECT ends_at = :'end1'::timestamptz FROM public.private_calls WHERE id = :'k1'));
INSERT INTO public.user_blocks(blocker_id, blocked_id) VALUES (:'D', :'F');
SELECT t('a person blocked by someone in the call cannot be added through a third person', 'authenticated', :'C', format('SELECT private_call_invite(%L, %L)::text', :'k1', :'F'), 'ERROR: This member cannot be called right now%');
DELETE FROM public.user_blocks;
SELECT t('one person leaves and the others carry on', 'authenticated', :'E', format('SELECT private_call_leave(%L)::text', :'k1'), '%"status": "active"%"my_status": "left"%');
SELECT chk('the person who left starts their cooldown at once', (SELECT until > now() + interval '239 minutes' FROM public.private_call_cooldowns WHERE user_id = :'E'));
SELECT t('the person who left can come back to the same call', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k1'), '%"my_status": "joined"%');
SELECT t('and leave again', 'authenticated', :'E', format('SELECT private_call_leave(%L)::text', :'k1'), '%"my_status": "left"%');
SELECT t('a person who left cannot start a different call during the cooldown', 'authenticated', :'E', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'C'), 'ERROR: You can call again after your cooldown ends%');

-- Ending and cooldown
SELECT t('the last two: one hangs up and the call closes', 'authenticated', :'D', format('SELECT private_call_leave(%L)::text', :'k1'), '%"status": "ended"%"end_reason": "completed"%');
SELECT chk('everyone who was connected has a four-hour cooldown', (SELECT count(*) = 3 AND min(until) > now() + interval '239 minutes' AND max(until) <= now() + interval '240 minutes' FROM public.private_call_cooldowns));
SELECT t('the caller cannot call again during the cooldown', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'F'), 'ERROR: You can call again after your cooldown ends%');
SELECT t('the cooldown is shown to the member', 'authenticated', :'C', 'SELECT (private_call_status()->>''cooldown_until'' IS NOT NULL)::text', 'true');
SELECT t('someone in a cooldown cannot be called by another member either', 'authenticated', :'F', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'C'), 'ERROR: This member cannot be called right now%');
SELECT t('messaging is untouched by the cooldown', 'authenticated', :'C', format('INSERT INTO direct_messages(sender_id, recipient_id, sender_username, content) VALUES (%L, %L, %L, %L) RETURNING %L', :'C', :'F', 'Member_c', 'hello', 'sent'), 'sent');
SELECT t('a closed call accepts no more sound or picture', 'authenticated', :'C', format('SELECT private_call_publish(%L, %L, %L, NULL, true, false)::text', :'k1', 'sess-late', 'a4'), 'ERROR: This call has ended%');
SELECT t('a closed call cannot be joined', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k1'), 'ERROR: This call has ended%');
SELECT fresh();

-- Declined, unanswered and cancelled calls cost nothing
SELECT t('after the cooldown the member can call again', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'video', :'D'), '%"call_id"%');
SELECT id AS k2 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
SELECT t('declining closes the call', 'authenticated', :'D', format('SELECT private_call_answer(%L, false)::text', :'k2'), '%"status": "ended"%"end_reason": "declined"%');
SELECT chk('a declined call starts no cooldown for anyone', (SELECT count(*) = 0 FROM public.private_call_cooldowns));
SELECT t('the caller can call again straight away', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), '%"call_id"%');
SELECT id AS k3 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
UPDATE public.private_call_participants SET ring_expires_at = now() - interval '1 second' WHERE call_id = :'k3' AND status = 'ringing';
SELECT t('after 45 seconds without an answer the call closes as unanswered', 'authenticated', :'C', format('SELECT private_call_heartbeat(%L)::text', :'k3'), '%"status": "ended"%"end_reason": "unanswered"%');
SELECT chk('the person who did not answer has a missed call and one notice', (SELECT status = 'missed' FROM public.private_call_participants WHERE call_id = :'k3' AND user_id = :'D') AND (SELECT count(*) = 1 FROM public.notifications WHERE user_id = :'D' AND body LIKE '%Missed voice call from @Member_c%' AND link = '/messages/' || :'C'));
SELECT t('an expired ring cannot be answered', 'authenticated', :'D', format('SELECT private_call_answer(%L, true)::text', :'k3'), 'ERROR: This call has ended%');
SELECT chk('an unanswered call starts no cooldown', (SELECT count(*) = 0 FROM public.private_call_cooldowns));
SELECT t('the caller rings again', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), '%"call_id"%');
SELECT id AS k5 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
SELECT t('and hangs up before an answer', 'authenticated', :'C', format('SELECT private_call_leave(%L)::text', :'k5'), '%"status": "ended"%"end_reason": "cancelled"%');
SELECT chk('a cancelled call is recorded as cancelled, missed for the other person, with no cooldown', (SELECT status = 'missed' FROM public.private_call_participants WHERE call_id = :'k5' AND user_id = :'D') AND (SELECT count(*) = 0 FROM public.private_call_cooldowns));
SELECT t('a fourth unanswered call to the same person within half an hour is refused', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), 'ERROR: Please wait a while before calling again%');
SELECT fresh();

-- Privacy choices
SELECT t('a member saves their own calling privacy', 'authenticated', :'D', format('INSERT INTO private_call_prefs(user_id, who_can_call) VALUES (%L, %L) RETURNING who_can_call', :'D', 'nobody'), 'nobody');
SELECT t('a member cannot change someone else''s calling privacy', 'authenticated', :'C', format('UPDATE private_call_prefs SET who_can_call = %L WHERE user_id = %L RETURNING 1', 'messaging', :'D'), 'null');
SELECT t('a member cannot read someone else''s calling privacy', 'authenticated', :'C', 'SELECT count(*)::text FROM private_call_prefs', '0');
SELECT t('"Nobody" refuses calls without saying why', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), 'ERROR: This member cannot be called right now%');
UPDATE public.private_call_prefs SET who_can_call = 'messaging', allow_video = false WHERE user_id = :'D';
SELECT t('video calls switched off refuses a video call', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'video', :'D'), 'ERROR: This member cannot be called right now%');
UPDATE public.private_call_prefs SET allow_video = true, allow_group = false, silence_calls = true WHERE user_id = :'D';
INSERT INTO public.user_blocks(blocker_id, blocked_id) VALUES (:'D', :'C');
SELECT t('a blocked member cannot call', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'D'), 'ERROR: This member cannot be called right now%');
SELECT t('a blocked member cannot reach them through a group call either', 'authenticated', :'C', format('SELECT (private_call_start(%L, NULL, %L)->''invited'')::text', 'voice', :'G'), '["00000000-0000-0000-0000-00000000000e"%');
SELECT id AS k4 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
SELECT chk('group invitations switched off and a block both keep that member out of the group call', (SELECT count(*) = 0 FROM public.private_call_participants WHERE call_id = :'k4' AND user_id = :'D'));
SELECT chk('a group call rings at most seven other people', (SELECT count(*) = 7 FROM public.private_call_participants WHERE call_id = :'k4' AND status = 'ringing'));
DELETE FROM public.user_blocks;

-- Group calls
SELECT t('someone who is not in the group cannot start its call', 'authenticated', :'N', format('SELECT private_call_start(%L, NULL, %L)::text', 'voice', :'G'), 'ERROR:%');
SELECT t('someone who is not in the group cannot be added to its call', 'authenticated', :'C', format('SELECT private_call_invite(%L, %L)::text', :'k4', :'N'), 'ERROR:%');
SELECT t('two group members join', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k4'), '%"status": "active"%');
SELECT t('a second group member joins', 'authenticated', :'F', format('SELECT private_call_answer(%L, true)::text', :'k4'), '%"my_status": "joined"%');
SELECT t('a full call refuses another invitation', 'authenticated', :'E', format('SELECT private_call_invite(%L, %L)::text', :'k4', :'D'), 'ERROR: This call is full%');
SELECT t('the person who started it leaves and the call carries on', 'authenticated', :'C', format('SELECT private_call_leave(%L)::text', :'k4'), '%"status": "active"%');
UPDATE public.private_call_participants SET last_seen_at = now() - interval '80 seconds' WHERE call_id = :'k4' AND user_id = :'F';
UPDATE public.private_call_participants SET ring_expires_at = now() + interval '5 minutes' WHERE call_id = :'k4' AND status = 'ringing';
SELECT t('a lost connection is noticed after 75 seconds', 'authenticated', :'E', format('SELECT private_call_heartbeat(%L)::text', :'k4'), '%"status": "active"%');
SELECT chk('the person whose connection dropped is marked as gone', (SELECT status = 'left' FROM public.private_call_participants WHERE call_id = :'k4' AND user_id = :'F'));
SELECT ends_at AS end4 FROM public.private_calls WHERE id = :'k4' \gset
SELECT t('they reconnect to the same call', 'authenticated', :'F', format('SELECT private_call_answer(%L, true)::text', :'k4'), '%"my_status": "joined"%');
SELECT chk('reconnecting did not restart the ten minutes', (SELECT ends_at = :'end4'::timestamptz FROM public.private_calls WHERE id = :'k4'));
UPDATE public.private_calls SET ends_at = now() - interval '1 second' WHERE id = :'k4';
SELECT t('at ten minutes the call ends for everyone', 'authenticated', :'F', format('SELECT private_call_heartbeat(%L)::text', :'k4'), '%"status": "ended"%"end_reason": "time_limit"%');
SELECT chk('people still ringing when it ended were not put in a cooldown', (SELECT count(*) = 3 FROM public.private_call_cooldowns));
SELECT fresh();

-- Abandoned calls close by themselves
SELECT t('a caller starts a call and then disappears', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'E'), '%"call_id"%');
UPDATE public.private_call_participants SET last_seen_at = now() - interval '5 minutes', ring_expires_at = now() - interval '4 minutes' WHERE call_id = (SELECT id FROM public.private_calls WHERE status <> 'ended');
SELECT t('the abandoned call is closed the next time anyone checks', 'authenticated', :'E', 'SELECT (jsonb_array_length(private_call_status()->''live''))::text', '0');
SELECT chk('no call is left open', (SELECT count(*) = 0 FROM public.private_calls WHERE status <> 'ended'));
SELECT fresh();

-- History and reports
SELECT t('a member sees their call history with one person', 'authenticated', :'C', format('SELECT jsonb_array_length(private_call_history(%L, NULL, 50))::text', :'D'), '4');
SELECT t('history shows how each call ended and how long it lasted', 'authenticated', :'D', format('SELECT private_call_history(%L, NULL, 50)::text', :'C'), '%"end_reason": "cancelled"%"end_reason": "unanswered"%"end_reason": "declined"%"seconds": 0%"end_reason": "completed"%');
SELECT t('group call history is kept with the group', 'authenticated', :'E', format('SELECT jsonb_array_length(private_call_history(NULL, %L, 50))::text', :'G'), '1');
SELECT t('someone who was never in those calls sees none of them', 'authenticated', :'N', format('SELECT jsonb_array_length(private_call_history(%L, NULL, 50))::text', :'D'), '0');
SELECT t('a person from the call can be reported', 'authenticated', :'D', format('SELECT private_call_report(%L, %L, %L)::text', :'k1', :'C', 'Kept calling after I asked them to stop'), '%');
SELECT t('someone who was not in the call cannot report from it', 'authenticated', :'N', format('SELECT private_call_report(%L, %L, %L)::text', :'k1', :'C', 'made up'), 'ERROR: You can only report someone from a call you were both part of%');
SELECT chk('one report is on file', (SELECT count(*) = 1 FROM public.private_call_reports));

-- Owner and staff
SELECT t('a member cannot open Communication Management', 'authenticated', :'C', 'SELECT private_call_overview()::text', 'ERROR: Owner or Admin access required%');
SELECT t('an Admin sees usage and reports but not the settings history', 'authenticated', :'A', 'SELECT private_call_overview()::text', '%"changes": []%"is_owner": false%');
SELECT t('the overview counts the calls made', 'authenticated', :'O', 'SELECT (private_call_overview()->>''connected_calls'') || ''/'' || (private_call_overview()->>''active_calls'') || ''/'' || jsonb_array_length(private_call_overview()->''open_reports'')', '2/0/1');
SELECT t('an Admin cannot change calling limits', 'authenticated', :'A', 'SELECT owner_set_private_call_settings(true, true, true, true, 20, 0, 8, 25)::text', 'ERROR: Owner access required%');
SELECT t('out-of-range limits are refused', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, true, true, true, 10, 240, 9, 25)::text', 'ERROR: Call length must be%');
SELECT t('the Owner changes the limits', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, true, true, true, 5, 60, 4, 10)::text', '%"max_minutes": 5%');
SELECT chk('the change is written to the permanent record with before and after', (SELECT count(*) = 1 AND bool_and(before->>'max_minutes' = '10' AND after->>'max_minutes' = '5' AND changed_by = :'O') FROM public.private_call_settings_history));
SELECT t('the permanent record cannot be edited, even by the service', 'service_role', null, 'UPDATE private_call_settings_history SET after = before RETURNING 1', 'ERROR: Calling records of this kind are permanent%');
SELECT t('the permanent record cannot be deleted, even by the service', 'service_role', null, 'DELETE FROM private_call_settings_history WHERE id > 0 RETURNING 1', 'ERROR: Calling records of this kind are permanent%');
SELECT t('saving the same limits again writes no extra record', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, true, true, true, 5, 60, 4, 10)::text', '%');
SELECT chk('still one record', (SELECT count(*) = 1 FROM public.private_call_settings_history));
SELECT t('new calls use the new limits', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'E'), '%"call_id"%');
SELECT id AS k6 FROM public.private_calls ORDER BY created_at DESC LIMIT 1 \gset
SELECT t('the call connects', 'authenticated', :'E', format('SELECT private_call_answer(%L, true)::text', :'k6'), '%"status": "active"%');
SELECT chk('the call ends five minutes after it connects', (SELECT ends_at - connected_at = interval '5 minutes' FROM public.private_calls WHERE id = :'k6'));
SELECT t('a member cannot restrict anyone', 'authenticated', :'C', format('SELECT staff_restrict_private_calls(%L, 24, %L)::text', :'E', 'no'), 'ERROR: Owner or Admin access required%');
SELECT t('the Owner cannot be restricted', 'authenticated', :'A', format('SELECT staff_restrict_private_calls(%L, 24, %L)::text', :'O', 'testing'), 'ERROR: The Owner cannot be restricted%');
SELECT t('an Admin restricts a member''s calling', 'authenticated', :'A', format('SELECT (staff_restrict_private_calls(%L, 24, %L) > 0)::text', :'E', 'Repeated unwanted calls'), 'true');
SELECT chk('the restricted member is taken out of their call, which then closes', (SELECT status = 'ended' FROM public.private_calls WHERE id = :'k6') AND (SELECT status = 'left' FROM public.private_call_participants WHERE call_id = :'k6' AND user_id = :'E'));
SELECT chk('with a 60-minute cooldown set, both people are held for an hour', (SELECT count(*) = 2 AND max(until) <= now() + interval '60 minutes' AND min(until) > now() + interval '59 minutes' FROM public.private_call_cooldowns));
SELECT fresh();
SELECT t('a restricted member cannot start calls', 'authenticated', :'E', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'C'), 'ERROR: Calling is restricted on your account%');
SELECT t('a restricted member cannot be called', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'E'), 'ERROR: This member cannot be called right now%');
SELECT t('an Admin lifts the restriction', 'authenticated', :'A', 'SELECT staff_lift_private_call_restriction((SELECT max(id) FROM private_call_overview() o, jsonb_to_recordset(o->''restrictions'') AS r(id bigint)))::text', '%');
SELECT chk('the restriction is kept on file as lifted', (SELECT count(*) = 1 AND bool_and(lifted_at IS NOT NULL AND lifted_by = :'A') FROM public.private_call_restrictions));
SELECT t('an Admin marks the report as reviewed', 'authenticated', :'A', 'SELECT staff_review_private_call_report((SELECT max(id) FROM private_call_overview() o, jsonb_to_recordset(o->''open_reports'') AS r(id bigint)))::text', '%');
SELECT chk('the report is kept on file as reviewed', (SELECT count(*) = 1 AND bool_and(reviewed_by = :'A') FROM public.private_call_reports));
SELECT t('the Owner pauses video calls only', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, false, true, true, 10, 240, 8, 25)::text', '%"allow_video": false%');
SELECT t('video calls are refused while paused', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'video', :'E'), 'ERROR: Video calls are paused right now%');
SELECT t('the Owner sets one call at a time', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, true, true, true, 10, 240, 8, 1)::text', '%"max_simultaneous_calls": 1%');
SELECT t('the first call starts', 'authenticated', :'C', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'E'), '%"call_id"%');
SELECT t('a second call at the same time is refused', 'authenticated', :'F', format('SELECT private_call_start(%L, NULL, %L)::text', 'voice', :'G'), 'ERROR: Calling is busy right now%');
SELECT t('the Owner switches calling off', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(false, true, true, true, 10, 240, 8, 25)::text', '%"calling_enabled": false%');
SELECT t('a ringing call cannot be answered while calling is off', 'authenticated', :'E', 'SELECT private_call_answer((SELECT id FROM private_calls WHERE status <> ''ended''), true)::text', 'ERROR: Calling is switched off right now%');
SELECT t('but it can still be declined', 'authenticated', :'E', 'SELECT private_call_answer((SELECT id FROM private_calls WHERE status <> ''ended''), false)::text', '%"status": "ended"%');
SELECT t('no new call can start while calling is off', 'authenticated', :'F', format('SELECT private_call_start(%L, %L, NULL)::text', 'voice', :'C'), 'ERROR: Calling is switched off right now%');
SELECT t('the Owner switches calling back on with the approved limits', 'authenticated', :'O', 'SELECT owner_set_private_call_settings(true, true, true, true, 10, 240, 8, 25)::text', '%"calling_enabled": true%');
SELECT chk('private calls never created or changed a live show', (SELECT count(*) = 0 FROM public.live_streams));
SELECT chk('no sound, picture or recording of any call is stored anywhere', (SELECT count(*) = 0 FROM information_schema.columns WHERE table_schema = 'public' AND table_name LIKE 'private_call%' AND column_name ~ '(record|media|blob|file|url)'));
DROP FUNCTION public.chk(text, boolean); DROP FUNCTION public.fresh();
