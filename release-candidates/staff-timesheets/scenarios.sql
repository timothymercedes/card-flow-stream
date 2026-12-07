\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set M '00000000-0000-0000-0000-00000000000c'
\set S '00000000-0000-0000-0000-00000000000d'
\set U '00000000-0000-0000-0000-00000000000e'

-- Who may reach anything at all
SELECT tc('a member is told they are not staff', c(:'U'), 'SELECT staff_time_status()::text', '%"is_staff": false%');
SELECT tc('a member cannot clock in', c(:'U'), 'SELECT staff_clock_in()::text', 'ERROR: Staff access required%');
SELECT tc('a member''s activity is never recorded', c(:'U'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT tc('a visitor cannot call the timesheet functions', '{"role":"anon"}', 'SELECT staff_time_status()::text', 'ERROR: permission denied%');
SELECT tc('staff cannot read the shifts table directly', c(:'A'), 'SELECT count(*)::text FROM staff_shifts', 'ERROR: permission denied%');
SELECT tc('staff cannot read the activity table directly', c(:'A'), 'SELECT count(*)::text FROM staff_shift_activity', 'ERROR: permission denied%');
SELECT tc('staff cannot write themselves a shift', c(:'A'), $$INSERT INTO staff_shifts(staff_id, staff_role, clock_in, clock_out) VALUES ('00000000-0000-0000-0000-00000000000b','admin', now() - interval '9 hours', now()) RETURNING 'in'$$, 'ERROR: permission denied%');
SELECT tc('staff cannot approve by writing to the corrections table', c(:'A'), $$UPDATE staff_time_corrections SET status = 'approved' RETURNING 'x'$$, 'ERROR: permission denied%');
SELECT tc('the Owner cannot edit the shifts table directly either', c(:'O'), $$UPDATE staff_shifts SET clock_out = now() RETURNING 'x'$$, 'ERROR: permission denied%');

-- Monitoring notice comes first
SELECT tc('clocking in is refused before the monitoring notice is acknowledged', c(:'A'), 'SELECT staff_clock_in()::text', 'ERROR: Acknowledge the monitoring notice before clocking in%');
SELECT tc('an out-of-date notice cannot be acknowledged', c(:'A'), $$SELECT 'x' FROM staff_time_acknowledge(0)$$, 'ERROR: Read the current monitoring notice first%');
SELECT tc('the Admin acknowledges the notice', c(:'A'), $$SELECT 'done' FROM staff_time_acknowledge(1)$$, 'done');
SELECT tc('...and it is remembered', c(:'A'), 'SELECT staff_time_status()::text', '%"acknowledged": true%');

-- Clocking in and out, breaks
SELECT tc('the Admin clocks in', c(:'A'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT tc('a second clock-in is refused', c(:'A'), 'SELECT staff_clock_in()::text', 'ERROR: You are already clocked in%');
SELECT tc('status shows the open shift', c(:'A'), $$SELECT (staff_time_status()->'shift'->>'clock_in' IS NOT NULL)::text$$, 'true');
SELECT tc('interaction in the staff area is recorded while clocked in', c(:'A'), 'SELECT staff_activity_ping(true)::text', 'true');
SELECT tc('a quiet report in the same minute does not erase it', c(:'A'), 'SELECT staff_activity_ping(false)::text', 'true');
SELECT ta('...one row for the minute, still marked as interaction', $$SELECT count(*)::text || bool_and(interacted)::text FROM staff_shift_activity$$, '1true');
SELECT tc('the Admin starts a break', c(:'A'), $$SELECT (staff_break_start() ? 'started_at')::text$$, 'true');
SELECT tc('a second break at the same time is refused', c(:'A'), 'SELECT staff_break_start()::text', 'ERROR: You are already on a break%');
SELECT tc('nothing is recorded during a break', c(:'A'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT tc('the Admin ends the break', c(:'A'), $$SELECT (staff_break_end() ? 'ended_at')::text$$, 'true');
SELECT tc('ending a break twice is refused', c(:'A'), 'SELECT staff_break_end()::text', 'ERROR: You are not on a break%');
SELECT tc('a break cannot start without a shift', c(:'M'), 'SELECT staff_break_start()::text', 'ERROR: Clock in before starting a break%');
-- (rehearsal: the shift began 8 hours ago, with a 30-minute break, 120 minutes with interaction, 60 without, the rest unreported)
SELECT ta('(rehearsal: move the shift 8 hours back)', $$UPDATE staff_shifts SET clock_in = now() - interval '8 hours' WHERE staff_id = '00000000-0000-0000-0000-00000000000b' RETURNING 'ok'$$, 'ok');
SELECT ta('(rehearsal: the break was 30 minutes)', $$UPDATE staff_shift_breaks SET started_at = now() - interval '4 hours', ended_at = now() - interval '3 hours 30 minutes' RETURNING 'ok'$$, 'ok');
SELECT ta('(rehearsal: minute reports)', $$WITH s AS (SELECT id FROM staff_shifts LIMIT 1), d AS (DELETE FROM staff_shift_activity), i AS (INSERT INTO staff_shift_activity SELECT s.id, '00000000-0000-0000-0000-00000000000b', date_trunc('minute', now()) - make_interval(mins => g + 30), g <= 120 FROM s, generate_series(1, 180) g RETURNING 1) SELECT count(*)::text FROM i$$, '180');
SELECT tc('the Admin clocks out', c(:'A'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT tc('clocking out twice is refused', c(:'A'), 'SELECT staff_clock_out()::text', 'ERROR: You are not clocked in%');
SELECT tc('nothing is recorded after clocking out', c(:'A'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT ta('...the activity record did not grow', 'SELECT count(*)::text FROM staff_shift_activity', '180');

-- Clocked hours stay whole: minutes without interaction are reported, never deducted
SELECT tc('the Admin sees their own shift', c(:'A'), 'SELECT count(*)::text FROM staff_time_my_shifts(now() - interval ''7 days'', now() + interval ''1 day'')', '1');
SELECT tc('clocked time is the full 8 hours', c(:'A'), $$SELECT round(extract(epoch FROM ((j->>'clock_out')::timestamptz - (j->>'clock_in')::timestamptz)) / 60)::text FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j$$, '480');
SELECT tc('...with 120 minutes of interaction and 60 without reported beside it', c(:'A'), $$SELECT (j->>'interaction_minutes') || '/' || (j->>'no_interaction_minutes') FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j$$, '120/60');
SELECT tc('...and the 30-minute break listed separately', c(:'A'), $$SELECT round(extract(epoch FROM ((j->'breaks'->0->>'ended_at')::timestamptz - (j->'breaks'->0->>'started_at')::timestamptz)) / 60)::text FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j$$, '30');
SELECT ta('no stored column holds a reduced or "paid" figure', $$SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name LIKE 'staff_shift%' AND column_name ~* 'paid|deduct|idle|unpaid|worked'$$, '0');
SELECT ta('the activity record holds only shift, person, minute and a yes/no', $$SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_name = 'staff_shift_activity'$$, 'interacted,minute,shift_id,staff_id');

-- Privacy between staff
SELECT tc('(Moderator acknowledges)', c(:'M'), $$SELECT 'done' FROM staff_time_acknowledge(1)$$, 'done');
SELECT tc('a Moderator sees none of the Admin''s shifts', c(:'M'), 'SELECT count(*)::text FROM staff_time_my_shifts(now() - interval ''7 days'', now() + interval ''1 day'')', '0');
SELECT tc('a Moderator cannot open the all-staff timesheets', c(:'M'), 'SELECT count(*)::text FROM owner_time_shifts(now() - interval ''7 days'', now())', 'ERROR: Owner access required%');
SELECT tc('an Admin cannot open the all-staff timesheets', c(:'A'), 'SELECT count(*)::text FROM owner_time_shifts(now() - interval ''7 days'', now())', 'ERROR: Owner access required%');
SELECT tc('an Admin cannot open a shift''s detail, even their own', c(:'A'), $$SELECT owner_time_shift_detail((SELECT (j->>'id')::uuid FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j LIMIT 1))::text$$, 'ERROR: Owner access required%');
SELECT tc('the Owner sees the shift', c(:'O'), 'SELECT count(*)::text FROM owner_time_shifts(now() - interval ''7 days'', now() + interval ''1 day'')', '1');

-- Corrections
SELECT tc('(Admin clocks in again)', c(:'A'), $$SELECT (staff_clock_in() ? 'id')::text$$, 'true');
SELECT tc('an open shift cannot be corrected yet', c(:'A'), $$SELECT staff_time_request_correction((SELECT id FROM (SELECT (j->>'id')::uuid id, j->>'clock_out' o FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j) x WHERE o IS NULL), now() - interval '2 hours', now() - interval '1 hour', 'Forgot to clock in on time')::text$$, 'ERROR: Clock out before asking for a correction%');
SELECT tc('(Admin clocks out)', c(:'A'), $$SELECT (staff_clock_out() ? 'id')::text$$, 'true');
\set first 'SELECT id FROM (SELECT (j->>''id'')::uuid id, (j->>''clock_in'')::timestamptz ci FROM staff_time_my_shifts(now() - interval ''7 days'', now() + interval ''1 day'') j) x ORDER BY ci LIMIT 1'
SELECT tc('a correction needs an explanation', c(:'A'), 'SELECT staff_time_request_correction((' || :'first' || '), now() - interval ''9 hours'', now() - interval ''1 hour'', ''late'')::text', 'ERROR: Explain the correction in a sentence%');
SELECT tc('the end must be after the start', c(:'A'), 'SELECT staff_time_request_correction((' || :'first' || '), now() - interval ''1 hour'', now() - interval ''9 hours'', ''Clocked in late by mistake'')::text', 'ERROR: The end must be after the start%');
SELECT tc('a correction cannot be in the future', c(:'A'), 'SELECT staff_time_request_correction((' || :'first' || '), now() - interval ''1 hour'', now() + interval ''3 hours'', ''Clocked in late by mistake'')::text', 'ERROR: A correction cannot be in the future%');
SELECT tc('a correction cannot exceed 24 hours', c(:'A'), 'SELECT staff_time_request_correction((' || :'first' || '), now() - interval ''30 hours'', now() - interval ''1 hour'', ''Clocked in late by mistake'')::text', 'ERROR: A shift cannot be longer than 24 hours%');
SELECT tc('nobody can ask to correct someone else''s shift', c(:'M'), $$SELECT staff_time_request_correction((SELECT t_admin('SELECT id::text FROM staff_shifts ORDER BY clock_in LIMIT 1'))::uuid, now() - interval '9 hours', now() - interval '1 hour', 'Changing the admin shift')::text$$, 'ERROR: That shift is not yours%');
SELECT tc('the Admin asks to start the shift an hour earlier', c(:'A'), 'SELECT (staff_time_request_correction((' || :'first' || '), now() - interval ''9 hours'', now() - interval ''1 hour'', ''Started at 9 but clocked in late'') IS NOT NULL)::text', 'true');
SELECT tc('a second request for the same shift waits', c(:'A'), 'SELECT staff_time_request_correction((' || :'first' || '), now() - interval ''9 hours'', now() - interval ''1 hour'', ''Started at 9 but clocked in late'')::text', 'ERROR: A correction for this shift is already waiting%');
SELECT ta('the request changes nothing until decided', $$SELECT count(*)::text FROM staff_shifts WHERE adjusted_by IS NOT NULL$$, '0');
SELECT tc('an Admin cannot approve it', c(:'A'), $$SELECT owner_time_decide((SELECT t_admin('SELECT id::text FROM staff_time_corrections LIMIT 1'))::uuid, true, NULL)::text$$, 'ERROR: Owner access required%');
SELECT tc('the Owner sees one pending request', c(:'O'), 'SELECT count(*)::text FROM owner_time_corrections(''pending'')', '1');
SELECT tc('a rejection needs a reason', c(:'O'), $$SELECT owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), false, '')::text$$, 'ERROR: Say why the correction is rejected%');
SELECT tc('the Owner approves it', c(:'O'), $$SELECT (owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), true, 'Confirmed with the schedule')->>'ok')$$, 'true');
SELECT tc('the Admin''s timesheet now shows 8 hours from the corrected start, marked as corrected', c(:'A'), $$SELECT round(extract(epoch FROM ((j->>'clock_out')::timestamptz - (j->>'clock_in')::timestamptz)) / 60)::text || (j->>'corrected') FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j ORDER BY (j->>'clock_in')::timestamptz LIMIT 1$$, '480true');
SELECT tc('...and still shows the times as first recorded', c(:'A'), $$SELECT ((j->>'recorded_clock_in') <> (j->>'clock_in'))::text FROM staff_time_my_shifts(now() - interval '7 days', now() + interval '1 day') j ORDER BY (j->>'clock_in')::timestamptz LIMIT 1$$, 'true');
SELECT ta('the request keeps the original times, who decided and when', $$SELECT (original_clock_in IS NOT NULL AND original_clock_out IS NOT NULL AND decided_by = '00000000-0000-0000-0000-00000000000a' AND decided_at IS NOT NULL AND status = 'approved')::text FROM staff_time_corrections$$, 'true');
SELECT tc('a decided request cannot be decided again', c(:'O'), $$SELECT owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('approved') j), false, 'Changed my mind')::text$$, 'ERROR: This correction was already decided%');
SELECT tc('the Moderator asks to add a shift that was never clocked', c(:'M'), $$SELECT (staff_time_request_correction(NULL, now() - interval '30 hours', now() - interval '22 hours', 'Worked yesterday, the app was down') IS NOT NULL)::text$$, 'true');
SELECT tc('the Owner approves it', c(:'O'), $$SELECT (owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), true, NULL)->>'ok')$$, 'true');
SELECT tc('the Moderator now has that shift, marked as added by correction', c(:'M'), $$SELECT (j->>'from_correction') || round(extract(epoch FROM ((j->>'clock_out')::timestamptz - (j->>'clock_in')::timestamptz)) / 3600)::text FROM staff_time_my_shifts(now() - interval '7 days', now()) j$$, 'true8');
SELECT tc('the Admin asks for times that overlap their other shift', c(:'A'), 'SELECT (staff_time_request_correction((' || :'first' || '), now() - interval ''9 hours'', now(), ''Actually worked straight through'') IS NOT NULL)::text', 'true');
SELECT tc('the Owner cannot approve overlapping shifts', c(:'O'), $$SELECT owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), true, NULL)::text$$, 'ERROR: The corrected times overlap another shift%');
SELECT tc('the Owner rejects it with a reason', c(:'O'), $$SELECT (owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j), false, 'Overlaps your second shift')->>'ok')$$, 'true');
SELECT tc('the Admin sees the decision and the reason', c(:'A'), $$SELECT (j->>'status') || ': ' || (j->>'decision_note') FROM staff_time_my_corrections() j ORDER BY (j->>'created_at')::timestamptz DESC LIMIT 1$$, 'rejected: Overlaps your second shift');
SELECT ta('a rejected request changed no times', $$SELECT count(*)::text FROM staff_shifts WHERE adjusted_by IN (SELECT id FROM staff_time_corrections WHERE status = 'rejected')$$, '0');

-- Work actually done during a shift comes from the existing admin action history
SELECT ta('(rehearsal: existing admin actions)', $$WITH i AS (INSERT INTO admin_action_log(admin_id, action, target_table, before_state, reason, created_at) VALUES
  ('00000000-0000-0000-0000-00000000000b', 'resolve_report', 'moderation_reports', '{"secret":"private message text"}', 'private reason text', now() - interval '6 hours'),
  ('00000000-0000-0000-0000-00000000000b', 'suspend_user', 'user_suspensions', NULL, 'private reason text', now() - interval '5 hours'),
  ('00000000-0000-0000-0000-00000000000b', 'after_hours_action', 'profiles', NULL, 'x', now() - interval '20 hours'),
  ('00000000-0000-0000-0000-00000000000c', 'other_staff_action', 'profiles', NULL, 'x', now() - interval '6 hours') RETURNING 1) SELECT count(*)::text FROM i$$, '4');
\set detail 'owner_time_shift_detail((SELECT t_admin(''SELECT id::text FROM staff_shifts WHERE staff_id = ''''00000000-0000-0000-0000-00000000000b'''' ORDER BY clock_in LIMIT 1''))::uuid)'
SELECT tc('the Owner sees the two actions taken during that shift, not ones outside it or by others', c(:'O'), 'SELECT jsonb_array_length(' || :'detail' || '->''work'')::text', '2');
SELECT tc('...as action, record type and time only', c(:'O'), 'SELECT (SELECT string_agg(k, '','' ORDER BY k) FROM jsonb_object_keys(' || :'detail' || '->''work''->0) k)', 'action,at,record');
SELECT tc('...never the contents or the reason text', c(:'O'), 'SELECT (' || :'detail' || '::text ~* ''private|secret'')::text', 'false');
SELECT tc('...with the minute-by-minute record beside it', c(:'O'), 'SELECT jsonb_array_length(' || :'detail' || '->''minutes'')::text', '180');
SELECT ta('no second copy of the admin actions was made', $$SELECT count(*)::text FROM information_schema.tables WHERE table_schema = 'public' AND table_name ~ '^staff_(time|shift).*(action|event|audit)'$$, '0');

-- Records are kept and cannot be rewritten, even by the server role
SELECT tc('a shift cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_shifts RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('a recorded clock-in cannot be changed', '{"role":"service_role"}', $$UPDATE staff_shifts SET clock_in = clock_in - interval '1 hour' RETURNING 'x'$$, 'ERROR: Recorded clock times cannot be changed%');
SELECT tc('a recorded clock-out cannot be changed', '{"role":"service_role"}', $$UPDATE staff_shifts SET clock_out = clock_out + interval '1 hour' WHERE clock_out IS NOT NULL RETURNING 'x'$$, 'ERROR: Recorded clock times cannot be changed%');
SELECT tc('a break cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_shift_breaks RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('activity cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_shift_activity RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('interaction cannot be turned into no interaction', '{"role":"service_role"}', $$UPDATE staff_shift_activity SET interacted = false WHERE interacted RETURNING 'x'$$, 'ERROR: Recorded activity cannot be changed%');
SELECT tc('a decided correction cannot be rewritten', '{"role":"service_role"}', $$UPDATE staff_time_corrections SET status = 'pending' WHERE status = 'approved' RETURNING 'x'$$, 'ERROR: A correction request cannot be rewritten%');
SELECT tc('a correction cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_time_corrections RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('an acknowledgment cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_time_policy_acks RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');

-- When a role is removed
SELECT tc('(Moderator clocks in)', c(:'M'), $$SELECT (staff_clock_in() ? 'id')::text$$, 'true');
SELECT ta('(the Moderator''s role is removed)', $$DELETE FROM user_roles WHERE user_id = '00000000-0000-0000-0000-00000000000c' RETURNING 'removed'$$, 'removed');
SELECT tc('activity stops being recorded at once', c(:'M'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT tc('timesheets can no longer be opened', c(:'M'), 'SELECT count(*)::text FROM staff_time_my_shifts(now() - interval ''7 days'', now())', 'ERROR: Staff access required%');
SELECT tc('the open shift can still be closed, so it does not run on', c(:'M'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT tc('a new shift cannot be started', c(:'M'), 'SELECT staff_clock_in()::text', 'ERROR: Staff access required%');
SELECT tc('the Owner still has the former Moderator''s records', c(:'O'), $$SELECT count(*)::text FROM owner_time_shifts(now() - interval '7 days', now() + interval '1 day') j WHERE j->>'staff_id' = '00000000-0000-0000-0000-00000000000c'$$, '2');
