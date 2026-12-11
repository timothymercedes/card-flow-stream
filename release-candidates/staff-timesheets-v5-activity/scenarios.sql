-- Step 5 scenarios. Invented accounts only: Owner (a), Admin (b), member (e), Admin G (10), Moderator H (11) from the earlier steps.
\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set U '00000000-0000-0000-0000-00000000000e'
\set G '00000000-0000-0000-0000-000000000010'
\set H '00000000-0000-0000-0000-000000000011'
\set week 'now() - interval ''7 days'', now() + interval ''1 day'''
\set last 'FROM staff_shift_idle_periods WHERE staff_id = gid() ORDER BY created_at DESC, started_at DESC LIMIT 1'
SELECT ta('(rehearsal: every shift left open by the earlier steps is closed)', $$UPDATE staff_shift_breaks SET ended_at = now() WHERE ended_at IS NULL; UPDATE staff_shifts SET clock_out = now() WHERE clock_out IS NULL; SELECT 'ok'$$, 'ok');
SELECT ta('(rehearsal helpers: G''s newest shift, and letting N minutes pass for everything in it)', $$CREATE FUNCTION public.gshift() RETURNS uuid LANGUAGE sql AS 'SELECT id FROM public.staff_shifts WHERE staff_id = public.gid() ORDER BY created_at DESC LIMIT 1';
  CREATE FUNCTION public.gpass(_m integer) RETURNS text LANGUAGE plpgsql AS 'DECLARE i interval := make_interval(mins => _m); BEGIN
    UPDATE public.staff_shift_idle_periods SET started_at = started_at - i, ended_at = ended_at - i, last_confirmed_at = last_confirmed_at - i WHERE shift_id = public.gshift();
    UPDATE public.staff_shift_breaks SET started_at = started_at - i, ended_at = ended_at - i WHERE shift_id = public.gshift();
    UPDATE public.staff_time_presence SET last_seen_at = last_seen_at - i, last_interaction_at = last_interaction_at - i, reminded_for = reminded_for - i WHERE staff_id = public.gid();
    RETURN ''ok''; END'; SELECT 'ok'$$, 'ok');
SELECT ta('(rehearsal helper: G''s current status)', $$CREATE FUNCTION public.gst() RETURNS text LANGUAGE sql AS 'SELECT public.staff_time_live(public.gid())->>''status'''; SELECT 'ok'$$, 'ok');

-- 1. Defaults, the updated notice and the six statuses
SELECT tc('the status reports 5 minutes idle, 15 minutes away and a 30-minute reminder', c(:'G'), $$SELECT (j->'activity_settings'->>'idle_seconds') || '/' || (j->'activity_settings'->>'away_seconds') || '/' || (j->'activity_settings'->>'reminder_seconds') || '/' || (j->>'idle_threshold_seconds') FROM staff_time_status() j$$, '300/900/1800/300');
SELECT tc('the notice changed, so everyone is asked to acknowledge it again', c(:'G'), $$SELECT (j->>'policy_version') || '/' || (j->>'acknowledged') FROM staff_time_status() j$$, '3/false');
SELECT tc('nobody can clock in on the earlier acknowledgment', c(:'G'), 'SELECT staff_clock_in()::text', 'ERROR: Acknowledge the monitoring notice before clocking in%');
SELECT tc('someone not clocked in is Clocked Out', c(:'G'), $$SELECT staff_time_status()->'live'->>'status'$$, 'clocked_out');
SELECT tc('an activity report while clocked out records nothing', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'reason') FROM staff_presence_beat(s1(), true) j$$, 'false/not_clocked_in');
SELECT ta('and leaves no presence behind', 'SELECT count(*)::text FROM staff_time_presence', '0');
SELECT tc('the Admin acknowledges the updated notice and clocks in', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text FROM (SELECT staff_time_acknowledge(3)) a$$, 'true');
SELECT ta('clocked in but not yet heard from is Offline, never Active by assumption', 'SELECT gst()', 'offline');
SELECT tc('the first activity report makes the Admin Active', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->'live'->>'status') FROM staff_presence_beat(s1(), true) j$$, 'true/active');
SELECT tc('a member who is not staff records nothing', c(:'U'), $$SELECT staff_presence_beat(s1(), true)->>'reason'$$, 'not_staff');
SELECT t('a signed-out visitor cannot report activity', 'anon', NULL, $$SELECT staff_presence_beat(s1(), true)::text$$, 'ERROR: permission denied%');
SELECT ta('(rehearsal: the shift began twelve hours ago)', $$UPDATE staff_shifts SET clock_in = clock_in - interval '12 hours' WHERE staff_id = gid() AND clock_out IS NULL; UPDATE staff_time_policy_acks SET acknowledged_at = acknowledged_at - interval '12 hours' WHERE user_id = gid() AND policy_version = 3; UPDATE staff_time_activity_settings SET set_at = set_at - interval '1 day'; UPDATE staff_time_idle_settings SET set_at = set_at - interval '1 day'; SELECT 'ok'$$, 'ok');

-- 2. Idle at 5 minutes, away at 15, active again on return: one stretch, never counted twice
SELECT tc('an idle record begins and the Admin shows as Idle', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'kind') FROM staff_inactivity_begin('idle', s1()) j$$, 'true/idle');
SELECT ta('(status)', 'SELECT gst()', 'idle');
SELECT ta('(rehearsal: ten more minutes pass, with the page still confirming)', $$SELECT gpass(10) FROM (SELECT 1) a; UPDATE staff_shift_idle_periods SET last_confirmed_at = now() WHERE shift_id = gshift() AND ended_at IS NULL; UPDATE staff_time_presence SET last_seen_at = now() WHERE staff_id = gid(); SELECT 'ok'$$, 'ok');
SELECT tc('at 15 minutes the same stretch becomes Away', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'kind') FROM staff_inactivity_begin('away', s1()) j$$, 'true/away');
SELECT ta('(status)', 'SELECT gst()', 'away');
SELECT ta('the idle part ended exactly where the away part began', $$SELECT (i.ended_at = a.started_at)::text || '/' || i.end_reason FROM staff_shift_idle_periods i JOIN staff_shift_idle_periods a ON a.shift_id = i.shift_id AND a.kind = 'away' AND a.ended_at IS NULL WHERE i.staff_id = gid() AND i.kind = 'idle' AND i.end_reason = 'switched' ORDER BY i.started_at DESC LIMIT 1$$, 'true/switched');
SELECT ta('only one record is ever in progress', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL$$, '1');
SELECT tc('activity resumes: the record ends and the Admin is Active again at once', c(:'G'), $$SELECT (j->>'ended') || '/' || (j->>'kind') FROM staff_idle_end(s1()) j$$, 'true/away');
SELECT tc('(the next report)', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->'live'->>'status'$$, 'active');
SELECT ta('inactivity never clocked the Admin out', 'SELECT (clock_out IS NULL)::text FROM staff_shifts WHERE staff_id = gid() ORDER BY created_at DESC LIMIT 1', 'true');

-- 3. Tabs and devices are one person
SELECT ta('one presence row per person, however many tabs report', 'SELECT count(*)::text FROM staff_time_presence WHERE staff_id = gid()', '1');
SELECT tc('a second tab reports too', c(:'G'), $$SELECT staff_presence_beat(s2(), false)->>'recorded'$$, 'true');
SELECT ta('still one presence row', 'SELECT count(*)::text FROM staff_time_presence WHERE staff_id = gid()', '1');
SELECT tc('the Admin is working on device 1, so device 2 cannot start an idle record', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'reason') FROM staff_inactivity_begin('idle', s2()) j$$, 'false/active_elsewhere');
SELECT ta('(rehearsal: the last interaction anywhere was six minutes ago)', $$UPDATE staff_time_presence SET last_interaction_at = now() - interval '6 minutes' WHERE staff_id = gid() RETURNING 'ok'$$, 'ok');
SELECT tc('with no interaction anywhere for the idle time, device 2 may record it', c(:'G'), $$SELECT staff_inactivity_begin('idle', s2())->>'recorded'$$, 'true');
SELECT tc('interaction on device 1 ends the record that device 2 opened', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->'live'->>'status'$$, 'active');
SELECT ta('it ended as activity resumed, with an end time', $$SELECT end_reason || '/' || (ended_at IS NOT NULL)::text $$ || :'last', 'resumed/true');
SELECT tc('a report with no interaction from another device ends nothing', c(:'G'), $$SELECT staff_inactivity_begin('idle', s1(), 0)->>'recorded'$$, 'true');
SELECT tc('(device 2 reports, without interaction)', c(:'G'), $$SELECT staff_presence_beat(s2(), false)->'live'->>'status'$$, 'idle');
SELECT tc('(device 1 comes back)', c(:'G'), $$SELECT staff_idle_end(s1())->>'ended'$$, 'true');
SELECT ta('no two records of the shift overlap', $$SELECT count(*)::text FROM staff_shift_idle_periods x JOIN staff_shift_idle_periods y ON x.shift_id = gshift() AND x.shift_id = y.shift_id AND x.id < y.id AND x.started_at < coalesce(y.ended_at, y.last_confirmed_at) AND y.started_at < coalesce(x.ended_at, x.last_confirmed_at)$$, '0');

-- 4. Disconnection is its own record, worked out by the server alone
SELECT tc('(a fresh report)', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->>'recorded'$$, 'true');
SELECT ta('(rehearsal: 20 minutes pass with nothing heard from the Admin)', 'SELECT gpass(20)', 'ok');
SELECT ta('while nothing is heard the Admin shows as Offline, not Idle', 'SELECT gst()', 'offline');
SELECT ta('nothing is recorded during the silence itself', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE shift_id = gshift() AND kind = 'disconnected'$$, '0');
SELECT tc('the next report records the silence as one disconnection and the Admin is Active', c(:'G'), $$SELECT staff_presence_beat(s1(), false)->'live'->>'status'$$, 'active');
SELECT ta('it runs from the last moment the server heard from them until now', $$SELECT kind || '/' || end_reason || '/' || (ended_at - started_at BETWEEN interval '19 minutes 50 seconds' AND interval '20 minutes 10 seconds')::text $$ || :'last', 'disconnected/reconnected/true');
SELECT ta('no idle or away time was recorded for that silence', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE shift_id = gshift() AND kind IN ('idle', 'away') AND coalesce(ended_at, now()) > now() - interval '19 minutes'$$, '0');
SELECT tc('reporting again adds no second disconnection', c(:'G'), $$SELECT staff_presence_beat(s1(), false)->>'recorded'$$, 'true');
SELECT ta('(count)', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE shift_id = gshift() AND kind = 'disconnected'$$, '1');
SELECT tc('a browser cannot report a disconnection itself', c(:'G'), $$SELECT staff_inactivity_begin('disconnected', s1())::text$$, 'ERROR: Unknown idle report%');
SELECT tc('nor through the step 4 entry point', c(:'G'), $$SELECT staff_idle_begin('disconnected', s1())::text$$, 'ERROR: Unknown idle report%');
-- the connection drops while an idle record is open
SELECT ta('(rehearsal: quiet for six minutes)', $$UPDATE staff_time_presence SET last_interaction_at = now() - interval '6 minutes' WHERE staff_id = gid() RETURNING 'ok'$$, 'ok');
SELECT tc('an idle record is open', c(:'G'), $$SELECT staff_inactivity_begin('idle', s1())->>'recorded'$$, 'true');
SELECT ta('(rehearsal: 18 minutes pass with the page confirming, then 12 minutes with the connection lost)', $$SELECT gpass(18) FROM (SELECT 1) a; UPDATE staff_shift_idle_periods SET last_confirmed_at = now() WHERE shift_id = gshift() AND ended_at IS NULL; UPDATE staff_time_presence SET last_seen_at = now() WHERE staff_id = gid(); SELECT gpass(12)$$, 'ok');
SELECT tc('on reconnecting the Admin is Active', c(:'G'), $$SELECT staff_presence_beat(s2(), false)->'live'->>'status'$$, 'active');
SELECT ta('the idle record ended at its last confirmation, and the rest is a disconnection', $$SELECT string_agg(kind || ':' || end_reason || ':' || round(extract(epoch FROM ended_at - started_at) / 60)::text, ',' ORDER BY started_at) FROM (SELECT * FROM staff_shift_idle_periods WHERE shift_id = gshift() ORDER BY started_at DESC LIMIT 2) q$$, 'idle:disconnected:18,disconnected:reconnected:12');
SELECT ta('idle and disconnected time meet without overlapping', $$SELECT (i.ended_at = d.started_at)::text FROM (SELECT * FROM staff_shift_idle_periods WHERE shift_id = gshift() AND kind = 'idle' ORDER BY started_at DESC LIMIT 1) i, (SELECT * FROM staff_shift_idle_periods WHERE shift_id = gshift() AND kind = 'disconnected' ORDER BY started_at DESC LIMIT 1) d$$, 'true');

-- 5. Breaks
SELECT tc('the Admin starts a break and shows as On Break', c(:'G'), $$SELECT (staff_break_start() ? 'started_at')::text$$, 'true');
SELECT ta('(status)', 'SELECT gst()', 'on_break');
SELECT tc('reports during a break record nothing', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'reason') FROM staff_presence_beat(s1(), false) j$$, 'false/on_break');
SELECT ta('(rehearsal: the break lasts 40 minutes with the device asleep)', 'SELECT gpass(40)', 'ok');
SELECT tc('the Admin ends the break', c(:'G'), $$SELECT (staff_break_end() ? 'ended_at')::text$$, 'true');
SELECT tc('the first report after the break', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->'live'->>'status'$$, 'active');
SELECT ta('a break is never recorded as a disconnection or inactivity', $$SELECT count(*)::text FROM staff_shift_idle_periods p JOIN staff_shift_breaks b ON p.shift_id = gshift() AND b.shift_id = p.shift_id AND p.started_at < b.ended_at AND b.started_at < coalesce(p.ended_at, p.last_confirmed_at)$$, '0');

-- 6. The reminder
SELECT ta('(rehearsal: no interaction for 31 minutes, still connected)', $$SELECT gpass(31) FROM (SELECT 1) a; UPDATE staff_time_presence SET last_seen_at = now() - interval '30 seconds' WHERE staff_id = gid(); DELETE FROM notifications WHERE user_id = gid(); SELECT 'ok'$$, 'ok');
SELECT tc('a report without interaction sends the reminder', c(:'G'), $$SELECT staff_presence_beat(s1(), false)->>'remind'$$, 'true');
SELECT ta('one notice reached the Admin', $$SELECT count(*)::text || '/' || max(link) FROM notifications WHERE user_id = gid()$$, '1//admin/timesheet');
SELECT tc('the next report does not repeat it', c(:'G'), $$SELECT staff_presence_beat(s1(), false)->>'remind'$$, 'false');
SELECT ta('(still one notice)', $$SELECT count(*)::text FROM notifications WHERE user_id = gid()$$, '1');
SELECT ta('the reminder changed no hours and clocked nobody out', 'SELECT (clock_out IS NULL AND adjusted_clock_out IS NULL)::text FROM staff_shifts WHERE staff_id = gid() ORDER BY created_at DESC LIMIT 1', 'true');
SELECT tc('activity resets it', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->>'remind'$$, 'false');
SELECT ta('(rehearsal: quiet for 31 minutes again)', $$UPDATE staff_time_presence SET last_interaction_at = now() - interval '31 minutes' WHERE staff_id = gid() RETURNING 'ok'$$, 'ok');
SELECT tc('a new quiet stretch gets its own reminder', c(:'G'), $$SELECT staff_presence_beat(s1(), false)->>'remind'$$, 'true');
SELECT ta('(rehearsal: the notice service refuses everything)', $$CREATE OR REPLACE FUNCTION public.notifications_validate_insert() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''refused''; END'; UPDATE staff_time_presence SET last_interaction_at = now() - interval '40 minutes', reminded_for = NULL WHERE staff_id = gid(); SELECT 'ok'$$, 'ok');
SELECT tc('a notice that cannot be sent never blocks the activity report', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'remind') FROM staff_presence_beat(s1(), false) j$$, 'true/true');
SELECT tc('(active again)', c(:'G'), $$SELECT staff_presence_beat(s1(), true)->>'recorded'$$, 'true');

-- 7. Explanations: staff review their own records and ask for a correction
SELECT ta('(rehearsal: remember every record)', $$CREATE TABLE t_keep5 AS SELECT md5(string_agg(p::text, '|' ORDER BY p.id)) h FROM staff_shift_idle_periods p; SELECT 'ok'$$, 'ok');
SELECT tc('the Admin sees their own records, each with its kind, start and end', c(:'G'), 'SELECT bool_and(p ? ''kind'' AND p ? ''started_at'' AND p ? ''ended_at'')::text || ''/'' || (count(*) FILTER (WHERE p->>''kind'' = ''disconnected'') >= 2)::text FROM staff_time_my_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p', 'true/true');
SELECT tc('too short an explanation is refused', c(:'G'), $$SELECT staff_idle_request_review((SELECT t_admin('SELECT id::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND kind = ''idle'' AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1'))::uuid, 'reading')::text$$, 'ERROR: Explain what you were doing%');
SELECT tc('the Admin explains an idle record', c(:'G'), $$SELECT staff_idle_request_review((SELECT t_admin('SELECT id::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND kind = ''idle'' AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1'))::uuid, 'I was reading the evidence file for a dispute.')->>'status'$$, 'pending');
SELECT tc('but not twice', c(:'G'), $$SELECT staff_idle_request_review((SELECT t_admin('SELECT id::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND kind = ''idle'' AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1'))::uuid, 'I was reading the evidence file again.')::text$$, 'ERROR: You have already explained this record%');
SELECT tc('another Admin cannot explain this Admin''s record', c(:'A'), $$SELECT staff_idle_request_review((SELECT t_admin('SELECT id::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND kind = ''disconnected'' LIMIT 1'))::uuid, 'This is somebody else''s record.')::text$$, 'ERROR:%');
SELECT tc('the explanation shows on the Admin''s own timesheet', c(:'G'), 'SELECT string_agg(p->''review''->>''status'', '','') FROM staff_time_my_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p WHERE p->''review'' IS NOT NULL AND p->>''review'' <> ''null''', 'pending');
SELECT tc('an Admin cannot read the explanations', c(:'A'), $$SELECT count(*)::text FROM owner_idle_reviews('pending')$$, 'ERROR: Owner access required%');
SELECT tc('an Admin cannot decide one', c(:'A'), $$SELECT owner_idle_review_decide((SELECT t_admin('SELECT id::text FROM staff_idle_reviews LIMIT 1'))::uuid, true)::text$$, 'ERROR: Owner access required%');
SELECT tc('the Admin cannot decide their own', c(:'G'), $$SELECT owner_idle_review_decide((SELECT t_admin('SELECT id::text FROM staff_idle_reviews LIMIT 1'))::uuid, true)::text$$, 'ERROR: Owner access required%');
SELECT tc('the Owner sees it waiting', c(:'O'), $$SELECT count(*)::text || '/' || max(j->>'kind') FROM owner_idle_reviews('pending') j$$, '1/idle');
SELECT tc('the Owner accepts it', c(:'O'), $$SELECT owner_idle_review_decide((SELECT (j->>'id')::uuid FROM owner_idle_reviews('pending') j), true, 'Thanks, noted.')->>'status'$$, 'accepted');
SELECT tc('it cannot be decided twice', c(:'O'), $$SELECT owner_idle_review_decide((SELECT (j->>'id')::uuid FROM owner_idle_reviews('accepted') j), false)::text$$, 'ERROR: That explanation has already been answered%');
SELECT ta('explaining and accepting changed no record: nothing is erased or shortened', $$SELECT (md5(string_agg(p::text, '|' ORDER BY p.id)) = (SELECT h FROM t_keep5))::text FROM staff_shift_idle_periods p$$, 'true');
SELECT tp('an answered explanation cannot be edited, even with full database rights', $$UPDATE staff_idle_reviews SET status = 'declined' RETURNING 'edited'$$, 'ERROR: A recorded explanation cannot be rewritten%');
SELECT tp('or deleted', $$DELETE FROM staff_idle_reviews RETURNING 'deleted'$$, 'ERROR: Timesheet records cannot be removed%');

-- 8. Settings: Owner only, history kept
SELECT tc('an Admin cannot change the times', c(:'A'), 'SELECT owner_time_set_activity_settings(600, 1200, 2400)::text', 'ERROR: Owner access required%');
SELECT tc('the away time must be longer than the idle time', c(:'O'), 'SELECT owner_time_set_activity_settings(600, 600, 2400)::text', 'ERROR: The away time must be longer%');
SELECT tc('the reminder cannot come before the away time', c(:'O'), 'SELECT owner_time_set_activity_settings(300, 900, 600)::text', 'ERROR: The reminder must come at or after%');
SELECT tc('the Owner changes them', c(:'O'), $$SELECT (j->>'idle_seconds') || '/' || (j->>'away_seconds') || '/' || (j->>'reminder_seconds') FROM owner_time_set_activity_settings(600, 1200, 2400) j$$, '600/1200/2400');
SELECT tc('staff are told the new times', c(:'G'), $$SELECT (j->'activity_settings'->>'idle_seconds') || '/' || (j->>'idle_threshold_seconds') FROM staff_time_status() j$$, '600/600');
SELECT ta('the earlier values stay on record', $$SELECT string_agg(idle_seconds::text, ',' ORDER BY set_at) FROM staff_time_activity_settings$$, '300,600');
SELECT tp('the history cannot be edited', $$UPDATE staff_time_activity_settings SET idle_seconds = 60 RETURNING 'edited'$$, 'ERROR: A recorded setting cannot be changed%');
SELECT tc('the Owner returns to the defaults', c(:'O'), $$SELECT owner_time_set_activity_settings(300, 900, 1800)->>'idle_seconds'$$, '300');

-- 9. Who can see what
SELECT tc('an Admin cannot see the team''s live status', c(:'A'), 'SELECT count(*)::text FROM owner_time_live_status()', 'ERROR: Owner access required%');
SELECT tc('a Moderator cannot either', c(:'H'), 'SELECT count(*)::text FROM owner_time_live_status()', 'ERROR: Owner access required%');
SELECT tc('the Owner sees every staff member with exactly one status each', c(:'O'), $$SELECT (count(*) = count(DISTINCT j->>'staff_id'))::text || '/' || bool_and(j->>'status' IN ('active', 'idle', 'away', 'on_break', 'offline', 'clocked_out'))::text || '/' || max(j->>'status') FILTER (WHERE j->>'staff_id' = '00000000-0000-0000-0000-000000000010') FROM owner_time_live_status() j$$, 'true/true/active');
SELECT tc('staff cannot read presence, settings or explanations directly', c(:'G'), 'SELECT (SELECT count(*) FROM staff_time_presence)::text', 'ERROR: permission denied%');
SELECT tc('(settings)', c(:'O'), 'SELECT count(*)::text FROM staff_time_activity_settings', 'ERROR: permission denied%');
SELECT tc('(explanations)', c(:'O'), 'SELECT count(*)::text FROM staff_idle_reviews', 'ERROR: permission denied%');
SELECT tc('the internal status reader cannot be called from the browser', c(:'A'), $$SELECT staff_time_live('00000000-0000-0000-0000-000000000010')::text$$, 'ERROR: permission denied%');
SELECT ta('row-level security is on and forced for the three new tables, with no policy', $$SELECT string_agg(relname || ':' || relrowsecurity || relforcerowsecurity || (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname), ',' ORDER BY relname) FROM pg_class c WHERE relname IN ('staff_time_activity_settings', 'staff_time_presence', 'staff_idle_reviews')$$, 'staff_idle_reviews:truetrue0,staff_time_activity_settings:truetrue0,staff_time_presence:truetrue0');
SELECT tc('the Owner''s company view never includes which tab or device reported', c(:'O'), 'SELECT bool_and(NOT (p ? ''client_session''))::text FROM owner_time_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p', 'true');

-- 10. Hours are untouched and the rest of timekeeping still works
SELECT ta('(rehearsal: remember the shift)', $$CREATE TABLE t_keep6 AS SELECT id, clock_in FROM staff_shifts WHERE staff_id = gid() AND clock_out IS NULL; SELECT 'ok'$$, 'ok');
SELECT tc('the Admin clocks out', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT tc('and is Clocked Out', c(:'G'), $$SELECT staff_time_status()->'live'->>'status'$$, 'clocked_out');
SELECT tc('recorded shift time is still clock-out minus clock-in, with no inactivity deducted', c(:'G'), 'SELECT (((j->>''clock_out'')::timestamptz - (j->>''clock_in'')::timestamptz) > interval ''11 hours 59 minutes'')::text FROM staff_time_my_shifts(' || :'week' || ') j WHERE j->>''id'' = (SELECT t_admin(''SELECT id::text FROM t_keep6''))', 'true');
SELECT ta('no record reaches outside its shift', $$SELECT count(*)::text FROM staff_shift_idle_periods p JOIN staff_shifts s ON s.id = p.shift_id WHERE s.id = gshift() AND (p.started_at < s.clock_in OR coalesce(p.ended_at, p.last_confirmed_at) > coalesce(s.clock_out, now()))$$, '0');
SELECT ta('idle, away and disconnected time together never exceed the shift', $$SELECT bool_and(q.t <= extract(epoch FROM s.clock_out - s.clock_in))::text FROM staff_shifts s JOIN (SELECT shift_id, sum(extract(epoch FROM ended_at - started_at)) t FROM staff_shift_idle_periods WHERE ended_at IS NOT NULL GROUP BY 1) q ON q.shift_id = s.id WHERE s.id = gshift()$$, 'true');
SELECT tc('the Owner keeps time under the same rules', c(:'O'), $$SELECT (staff_clock_in() ? 'clock_in')::text || '/' || (staff_presence_beat(s2(), true)->'live'->>'status') FROM (SELECT staff_time_acknowledge(3)) a$$, 'true/active');
SELECT ta('(rehearsal: the Owner has been quiet for six minutes)', $$UPDATE staff_time_presence SET last_interaction_at = now() - interval '6 minutes' WHERE staff_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'ok'$$, 'ok');
SELECT tc('the Owner''s own idle record and explanation are kept as a note nobody decides', c(:'O'), $$SELECT staff_idle_request_review((b->>'id')::uuid, 'Reviewing monthly figures on paper.')->>'status' FROM (SELECT staff_inactivity_begin('idle', s2()) b) x, (SELECT staff_idle_end(s2()) e) y$$, 'noted');
SELECT tc('the Owner clocks out', c(:'O'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
