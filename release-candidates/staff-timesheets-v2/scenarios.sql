\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set S '00000000-0000-0000-0000-00000000000d'
\set U '00000000-0000-0000-0000-00000000000e'
\set F '00000000-0000-0000-0000-00000000000f'
\set ownpending '(SELECT t_admin(''SELECT id::text FROM staff_time_corrections WHERE status = ''''pending'''' AND staff_id = ''''00000000-0000-0000-0000-00000000000a'''' LIMIT 1''))::uuid'
\set fpending '(SELECT t_admin(''SELECT id::text FROM staff_time_corrections WHERE status = ''''pending'''' AND staff_id = ''''00000000-0000-0000-0000-00000000000f'''' LIMIT 1''))::uuid'
\set week 'now() - interval ''7 days'', now() + interval ''1 day'''
SELECT ta('(rehearsal: a second Admin joins)', $$WITH u AS (INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-00000000000f', 'f@test.invalid')), r AS (INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-00000000000f', 'admin') RETURNING 1) SELECT count(*)::text FROM r$$, '1');

-- The Owner keeps time like everyone else
SELECT tc('the Owner cannot clock in before acknowledging the notice', c(:'O'), 'SELECT staff_clock_in()::text', 'ERROR: Acknowledge the monitoring notice before clocking in%');
SELECT tc('the Owner acknowledges the notice', c(:'O'), $$SELECT 'done' FROM staff_time_acknowledge(1)$$, 'done');
SELECT tc('the Owner clocks in', c(:'O'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT tc('the Owner cannot clock in twice', c(:'O'), 'SELECT staff_clock_in()::text', 'ERROR: You are already clocked in%');
SELECT tc('the Owner''s interaction report is recorded while clocked in', c(:'O'), 'SELECT staff_activity_ping(true)::text', 'true');
SELECT tc('the Owner starts a break', c(:'O'), $$SELECT (staff_break_start() ? 'started_at')::text$$, 'true');
SELECT tc('nothing is recorded during the Owner''s break', c(:'O'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT tc('the Owner ends the break', c(:'O'), $$SELECT (staff_break_end() ? 'ended_at')::text$$, 'true');
SELECT tc('the Owner clocks out', c(:'O'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT tc('the Owner sees their own shift, with its break', c(:'O'), 'SELECT count(*)::text || ''/'' || sum(jsonb_array_length(j->''breaks''))::text FROM staff_time_my_shifts(' || :'week' || ') j', '1/1');
SELECT tc('the Owner''s own timesheet holds only the Owner''s shifts', c(:'O'), 'SELECT bool_and(j->>''staff_id'' = ''00000000-0000-0000-0000-00000000000a'')::text FROM staff_time_my_shifts(' || :'week' || ') j', 'true');
SELECT tc('the Owner sees the whole company, themselves included', c(:'O'), 'SELECT (count(DISTINCT j->>''staff_id'') >= 3)::text FROM owner_time_shifts(' || :'week' || ') j', 'true');

-- Browser-reported interaction is never evidence of work
SELECT tc('a reported "interaction" minute creates no recorded staff action', c(:'O'), 'SELECT (j->>''interaction_minutes'') || ''/'' || (j->>''recorded_actions'') FROM staff_time_my_shifts(' || :'week' || ') j', '1/0');
SELECT tc('recorded staff actions come from the server''s own action history', c(:'O'), 'SELECT max((j->>''recorded_actions'')::int)::text FROM owner_time_shifts(' || :'week' || ') j WHERE j->>''staff_id'' = ''00000000-0000-0000-0000-00000000000b''', '2');
SELECT tc('interaction cannot be reported outside an open shift', c(:'A'), 'SELECT staff_activity_ping(true)::text', 'false');
SELECT ta('no function accepts a minute, a count or a shift from the browser', $$SELECT pg_get_function_identity_arguments('public.staff_activity_ping'::regproc)$$, '_interacted boolean');

-- The Owner's own correction needs someone else
SELECT tc('the Owner asks to correct their own shift', c(:'O'), 'SELECT (staff_time_request_correction((SELECT (j->>''id'')::uuid FROM staff_time_my_shifts(' || :'week' || ') j), now() - interval ''4 hours'', now() - interval ''1 hour'', ''Worked this morning before clocking in'') IS NOT NULL)::text', 'true');
SELECT tc('the Owner cannot approve their own correction', c(:'O'), 'SELECT owner_time_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: You cannot decide your own correction%');
SELECT tc('the Owner cannot reject their own correction either', c(:'O'), 'SELECT owner_time_decide(' || :'ownpending' || ', false, ''Never mind this one'')::text', 'ERROR: You cannot decide your own correction%');
SELECT tc('the Owner is told nobody can review it yet', c(:'O'), $$SELECT staff_time_status()->>'has_reviewer'$$, 'false');
SELECT tc('an Admin who was not appointed cannot see it', c(:'A'), 'SELECT count(*)::text FROM staff_time_review_queue()', 'ERROR: Reviewer access required%');
SELECT tc('...or decide it', c(:'A'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: Reviewer access required%');
SELECT tc('...or decide it through the Owner''s function', c(:'A'), 'SELECT owner_time_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: Owner access required%');

-- Only the Owner appoints, and only an Admin who is not an Owner can be appointed
SELECT tc('an Admin cannot appoint themselves', c(:'A'), $$SELECT 'x' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000b', true)$$, 'ERROR: Owner access required%');
SELECT tc('an Admin cannot see who the reviewers are', c(:'A'), 'SELECT count(*)::text FROM owner_time_reviewers()', 'ERROR: Owner access required%');
SELECT tc('the Owner cannot appoint themselves', c(:'O'), $$SELECT 'x' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000a', true)$$, 'ERROR: An Owner cannot review Owner corrections%');
SELECT tc('Support cannot be appointed', c(:'O'), $$SELECT 'x' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000d', true)$$, 'ERROR: The reviewer must be an Admin%');
SELECT tc('a member cannot be appointed', c(:'O'), $$SELECT 'x' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000e', true)$$, 'ERROR: The reviewer must be an Admin%');
SELECT tc('the Owner appoints the first Admin', c(:'O'), $$SELECT 'done' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000b', true)$$, 'done');
SELECT tc('appointing twice makes no second appointment', c(:'O'), $$SELECT count(*)::text FROM (SELECT owner_time_set_reviewer('00000000-0000-0000-0000-00000000000b', true)) x, owner_time_reviewers() r$$, '1');
SELECT tc('the appointed Admin is told they are a reviewer', c(:'A'), $$SELECT staff_time_status()->>'is_reviewer'$$, 'true');
SELECT tc('the other Admin is not', c(:'F'), $$SELECT staff_time_status()->>'is_reviewer'$$, 'false');
SELECT tc('the Owner is told a reviewer is in place', c(:'O'), $$SELECT staff_time_status()->>'has_reviewer'$$, 'true');

-- What a reviewer can and cannot reach
SELECT tc('the reviewer sees the Owner''s request', c(:'A'), 'SELECT count(*)::text FROM staff_time_review_queue()', '1');
SELECT tc('...and only requests made by the Owner', c(:'A'), $$SELECT bool_and(j->>'staff_id' = '00000000-0000-0000-0000-00000000000a')::text FROM staff_time_review_queue() j$$, 'true');
SELECT tc('the reviewer still cannot open the company timesheets', c(:'A'), 'SELECT count(*)::text FROM owner_time_shifts(' || :'week' || ')', 'ERROR: Owner access required%');
SELECT tc('the reviewer still cannot list staff corrections', c(:'A'), 'SELECT count(*)::text FROM owner_time_corrections(NULL)', 'ERROR: Owner access required%');
SELECT tc('the reviewer still cannot open a shift''s detail', c(:'A'), $$SELECT owner_time_shift_detail((SELECT t_admin('SELECT id::text FROM staff_shifts WHERE staff_id = ''00000000-0000-0000-0000-00000000000a'' LIMIT 1'))::uuid)::text$$, 'ERROR: Owner access required%');
SELECT tc('the reviewer''s own timesheet shows only their own shifts', c(:'A'), 'SELECT bool_and(j->>''staff_id'' = ''00000000-0000-0000-0000-00000000000b'')::text FROM staff_time_my_shifts(' || :'week' || ') j', 'true');
SELECT tc('(second Admin acknowledges)', c(:'F'), $$SELECT 'done' FROM staff_time_acknowledge(1)$$, 'done');
SELECT tc('(second Admin clocks in)', c(:'F'), $$SELECT (staff_clock_in() ? 'id')::text$$, 'true');
SELECT tc('(second Admin clocks out)', c(:'F'), $$SELECT (staff_clock_out() ? 'id')::text$$, 'true');
SELECT tc('the second Admin sees only their own shift, not the Owner''s or the first Admin''s', c(:'F'), 'SELECT count(*)::text || bool_and(j->>''staff_id'' = ''00000000-0000-0000-0000-00000000000f'')::text FROM staff_time_my_shifts(' || :'week' || ') j', '1true');
SELECT tc('(second Admin asks for a correction)', c(:'F'), 'SELECT (staff_time_request_correction((SELECT (j->>''id'')::uuid FROM staff_time_my_shifts(' || :'week' || ') j), now() - interval ''2 hours'', now() - interval ''1 hour'', ''Clocked in an hour late today'') IS NOT NULL)::text', 'true');
SELECT tc('the reviewer cannot see a staff member''s request', c(:'A'), 'SELECT count(*)::text FROM staff_time_review_queue()', '1');
SELECT tc('the reviewer cannot decide a staff member''s request', c(:'A'), 'SELECT staff_time_review_decide(' || :'fpending' || ', true, NULL)::text', 'ERROR: Only the Owner decides staff corrections%');
SELECT tc('the deciding step cannot be called directly by a reviewer', c(:'A'), 'SELECT staff_time_apply_decision(' || :'ownpending' || ', true, NULL, ''00000000-0000-0000-0000-00000000000b'')::text', 'ERROR: permission denied%');
SELECT tc('...or by the Owner, naming someone else as the decider', c(:'O'), 'SELECT staff_time_apply_decision(' || :'ownpending' || ', true, NULL, ''00000000-0000-0000-0000-00000000000b'')::text', 'ERROR: permission denied%');
SELECT tc('the reviewer list cannot be read directly', c(:'A'), 'SELECT count(*)::text FROM staff_time_reviewers', 'ERROR: permission denied%');
SELECT tc('nobody can write themselves in as a reviewer', c(:'F'), $$INSERT INTO staff_time_reviewers(reviewer_id, appointed_by) VALUES ('00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000a') RETURNING 'in'$$, 'ERROR: permission denied%');
SELECT tc('a visitor cannot call the reviewer functions', '{"role":"anon"}', 'SELECT count(*)::text FROM staff_time_review_queue()', 'ERROR: permission denied%');
SELECT tc('a member is refused', c(:'U'), 'SELECT count(*)::text FROM staff_time_review_queue()', 'ERROR: Reviewer access required%');
SELECT tc('Support is refused', c(:'S'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: Reviewer access required%');

-- The reviewer decides; the recorded times stay
SELECT ta('(rehearsal: note the Owner''s recorded times)', $$CREATE TABLE t_keep AS SELECT id, clock_in, clock_out FROM staff_shifts WHERE staff_id = '00000000-0000-0000-0000-00000000000a'; SELECT 'ok'$$, 'ok');
SELECT tc('the reviewer must give a reason to reject', c(:'A'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', false, '''')::text', 'ERROR: Say why the correction is rejected%');
SELECT tc('the reviewer approves the Owner''s correction', c(:'A'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', true, ''Matches the meeting calendar'')->>''ok''', 'true');
SELECT tc('the Owner''s timesheet shows the corrected 3 hours, marked as corrected', c(:'O'), 'SELECT round(extract(epoch FROM ((j->>''clock_out'')::timestamptz - (j->>''clock_in'')::timestamptz)) / 3600)::text || (j->>''corrected'') FROM staff_time_my_shifts(' || :'week' || ') j', '3true');
SELECT ta('the Owner''s originally recorded clock-in and clock-out are untouched', $$SELECT bool_and(s.clock_in = k.clock_in AND s.clock_out = k.clock_out)::text FROM staff_shifts s JOIN t_keep k USING (id)$$, 'true');
SELECT ta('the record names the reviewer as the one who decided, not the Owner', $$SELECT (decided_by = '00000000-0000-0000-0000-00000000000b' AND original_clock_in IS NOT NULL AND status = 'approved')::text FROM staff_time_corrections WHERE staff_id = '00000000-0000-0000-0000-00000000000a'$$, 'true');
SELECT tc('it cannot be decided a second time', c(:'A'), 'SELECT staff_time_review_decide((SELECT (j->>''id'')::uuid FROM staff_time_review_queue() j LIMIT 1), false, ''Changed my mind'')::text', 'ERROR: This correction was already decided%');
SELECT tc('the Owner sees the decision and the note', c(:'O'), $$SELECT (j->>'status') || ': ' || (j->>'decision_note') FROM staff_time_my_corrections() j$$, 'approved: Matches the meeting calendar');
SELECT tc('the Owner still decides staff corrections', c(:'O'), 'SELECT owner_time_decide(' || :'fpending' || ', true, NULL)->>''ok''', 'true');

-- Losing the role or the appointment ends the power at once; the history stays
SELECT tc('the Owner asks to add a shift that was never clocked', c(:'O'), $$SELECT (staff_time_request_correction(NULL, now() - interval '30 hours', now() - interval '22 hours', 'Worked yesterday without clocking in') IS NOT NULL)::text$$, 'true');
SELECT ta('(the reviewer''s Admin role is removed)', $$DELETE FROM user_roles WHERE user_id = '00000000-0000-0000-0000-00000000000b' RETURNING 'removed'$$, 'removed');
SELECT tc('a former Admin can no longer decide', c(:'A'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: Reviewer access required%');
SELECT tc('...or see the Owner''s requests', c(:'A'), 'SELECT count(*)::text FROM staff_time_review_queue()', 'ERROR: Reviewer access required%');
SELECT tc('the Owner is told no reviewer is in place', c(:'O'), $$SELECT staff_time_status()->>'has_reviewer'$$, 'false');
SELECT ta('(the role is given back)', $$INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-00000000000b', 'admin') RETURNING 'back'$$, 'back');
SELECT tc('the Owner ends the appointment', c(:'O'), $$SELECT 'done' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000b', false)$$, 'done');
SELECT tc('the former reviewer can no longer decide', c(:'A'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', true, NULL)::text', 'ERROR: Reviewer access required%');
SELECT tc('the Owner still sees the ended appointment, with who ended it', c(:'O'), $$SELECT (j->>'active') || (j->>'ended_by') FROM owner_time_reviewers() j$$, 'false00000000-0000-0000-0000-00000000000a');
SELECT tc('an appointment cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_time_reviewers RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('an ended appointment cannot be reopened or rewritten', '{"role":"service_role"}', $$UPDATE staff_time_reviewers SET ended_at = NULL RETURNING 'x'$$, 'ERROR: A reviewer appointment cannot be rewritten%');
SELECT tc('the Owner appoints the second Admin instead', c(:'O'), $$SELECT 'done' FROM owner_time_set_reviewer('00000000-0000-0000-0000-00000000000f', true)$$, 'done');
SELECT tc('the new reviewer rejects with a reason', c(:'F'), 'SELECT staff_time_review_decide(' || :'ownpending' || ', false, ''No record of work that day'')->>''ok''', 'true');
SELECT tc('the Owner sees the rejection and why', c(:'O'), $$SELECT (j->>'status') || ': ' || (j->>'decision_note') FROM staff_time_my_corrections() j ORDER BY (j->>'created_at')::timestamptz DESC LIMIT 1$$, 'rejected: No record of work that day');
SELECT ta('the rejected request added no shift', $$SELECT count(*)::text FROM staff_shifts WHERE staff_id = '00000000-0000-0000-0000-00000000000a'$$, '1');
SELECT tc('the Owner sees pending, approved and rejected requests across the company', c(:'O'), $$SELECT string_agg(DISTINCT j->>'status', ',' ORDER BY j->>'status') FROM owner_time_corrections(NULL) j$$, 'approved,rejected');

-- Still nothing can be rewritten
SELECT tc('the Owner''s recorded clock-in cannot be changed, even by the server role', '{"role":"service_role"}', $$UPDATE staff_shifts SET clock_in = clock_in - interval '1 hour' WHERE staff_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'x'$$, 'ERROR: Recorded clock times cannot be changed%');
SELECT tc('the Owner''s shift cannot be deleted', '{"role":"service_role"}', $$DELETE FROM staff_shifts WHERE staff_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'gone'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('a reviewer''s decision cannot be rewritten', '{"role":"service_role"}', $$UPDATE staff_time_corrections SET status = 'pending' WHERE staff_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'x'$$, 'ERROR: A correction request cannot be rewritten%');
