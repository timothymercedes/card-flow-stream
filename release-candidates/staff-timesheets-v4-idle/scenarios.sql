-- Step 4 scenarios. Invented accounts only: Owner (a), Admin (b), member (e) from the earlier steps, plus a new Admin (g) and Moderator (h).
\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set U '00000000-0000-0000-0000-00000000000e'
\set G '00000000-0000-0000-0000-000000000010'
\set H '00000000-0000-0000-0000-000000000011'
SELECT ta('(rehearsal: an Admin and a Moderator join, and two open pages are named)', $$WITH u AS (INSERT INTO auth.users(id, email) VALUES ('00000000-0000-0000-0000-000000000010', 'g@test.invalid'), ('00000000-0000-0000-0000-000000000011', 'h@test.invalid') RETURNING id),
  n AS (INSERT INTO notification_preferences(user_id) SELECT id FROM u ON CONFLICT DO NOTHING), r AS (INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-000000000010', 'admin'), ('00000000-0000-0000-0000-000000000011', 'moderator') RETURNING 1) SELECT count(*)::text FROM r$$, '2');
SELECT ta('(rehearsal helpers)', $$CREATE FUNCTION public.s1() RETURNS uuid LANGUAGE sql AS 'SELECT ''11111111-1111-1111-1111-111111111111''::uuid'; CREATE FUNCTION public.s2() RETURNS uuid LANGUAGE sql AS 'SELECT ''22222222-2222-2222-2222-222222222222''::uuid';
  CREATE FUNCTION public.gid() RETURNS uuid LANGUAGE sql AS 'SELECT ''00000000-0000-0000-0000-000000000010''::uuid'; SELECT 'ok'$$, 'ok');
\set week 'now() - interval ''7 days'', now() + interval ''1 day'''
-- G's periods, oldest first, read with the rehearsal's own hand.
\set last 'FROM staff_shift_idle_periods WHERE staff_id = gid() ORDER BY created_at DESC, started_at DESC LIMIT 1'

-- 1. The updated notice must be acknowledged again
SELECT tc('the Owner, who acknowledged the old notice, is asked again', c(:'O'), $$SELECT (staff_time_status()->>'policy_version') || '/' || (staff_time_status()->>'acknowledged')$$, '2/false');
SELECT tc('nobody can clock in on the old acknowledgment', c(:'G'), 'SELECT staff_clock_in()::text', 'ERROR: Acknowledge the monitoring notice before clocking in%');
SELECT tc('the old notice can no longer be acknowledged', c(:'G'), $$SELECT 'done' FROM staff_time_acknowledge(1)$$, 'ERROR: Read the current monitoring notice first%');
SELECT tc('the Admin acknowledges the updated notice', c(:'G'), $$SELECT 'done' FROM staff_time_acknowledge(2)$$, 'done');
SELECT ta('earlier acknowledgments are kept beside the new one', $$SELECT (count(*) FILTER (WHERE policy_version = 1) > 0)::text || count(*) FILTER (WHERE policy_version = 2) FROM staff_time_policy_acks$$, 'true1');
SELECT tc('the status reports the 3-minute threshold', c(:'G'), $$SELECT staff_time_status()->>'idle_threshold_seconds'$$, '180');

-- 2. Nothing is recorded unless clocked in, off break and acknowledged
SELECT tc('no idle period before clocking in', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'reason'$$, 'not_clocked_in');
SELECT ta('(rehearsal: a Moderator shift left open from before the update, never re-acknowledged)', $$INSERT INTO staff_shifts(staff_id, staff_role) VALUES ('00000000-0000-0000-0000-000000000011', 'moderator') RETURNING 'ok'$$, 'ok');
SELECT tc('someone still clocked in from before the update is not idle-tracked until they acknowledge', c(:'H'), $$SELECT staff_idle_begin('idle', s1())->>'reason'$$, 'not_acknowledged');
SELECT tc('a member who is not staff records nothing', c(:'U'), $$SELECT staff_idle_begin('idle', s1())->>'reason'$$, 'not_staff');
SELECT tc('an unknown kind is refused', c(:'G'), $$SELECT staff_idle_begin('asleep', s1())::text$$, 'ERROR: Unknown idle report%');
SELECT tc('the Admin clocks in', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT ta('(rehearsal: that shift began an hour ago)', $$UPDATE staff_shifts SET clock_in = clock_in - interval '1 hour' WHERE staff_id = gid() AND clock_out IS NULL RETURNING 'ok'$$, 'ok');

-- 3. Idle begins at the threshold moment and ends at the moment of return
SELECT tc('a threshold report cannot create idle time before collection or acknowledgment began', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'already_open') || '/' || ((j->>'started_at')::timestamptz >= (SELECT t_admin('SELECT greatest(min(set_at), (SELECT acknowledged_at FROM staff_time_policy_acks WHERE user_id = gid() AND policy_version = 2))::text FROM staff_time_idle_settings'))::timestamptz)::text FROM staff_idle_begin('idle', s1(), 90) j$$, 'true/false/true');
SELECT tc('reporting the same period again creates nothing new', c(:'G'), $$SELECT staff_idle_begin('idle', s1(), 0)->>'already_open'$$, 'true');
SELECT ta('there is exactly one period', 'SELECT count(*)::text FROM staff_shift_idle_periods WHERE staff_id = gid()', '1');
SELECT tc('the Admin sees it on their own timesheet as in progress', c(:'G'), 'SELECT (j->''idle_periods''->0->>''kind'') || ''/'' || (j->''idle_periods''->0->>''status'') FROM staff_time_my_shifts(' || :'week' || ') j WHERE j->>''clock_out'' IS NULL', 'idle/open');
SELECT tc('the page confirms the period is still going', c(:'G'), 'SELECT staff_idle_confirm(s1())::text', 'true');
SELECT tc('a different page cannot confirm it', c(:'G'), 'SELECT staff_idle_confirm(s2())::text', 'false');
SELECT tc('another staff member cannot end it', c(:'A'), $$SELECT staff_idle_end(s1())->>'ended'$$, 'false');
SELECT ta('it is still open after that attempt', 'SELECT (ended_at IS NULL AND flagged_at IS NULL)::text ' || :'last', 'true');
SELECT ta('(rehearsal: ten minutes pass)', $$UPDATE staff_shift_idle_periods SET started_at = started_at - interval '10 minutes', last_confirmed_at = last_confirmed_at - interval '1 minute' WHERE staff_id = gid() AND ended_at IS NULL RETURNING 'ok'$$, 'ok');
SELECT ta('inactivity never clocks anyone out', 'SELECT (clock_out IS NULL)::text FROM staff_shifts WHERE staff_id = gid() ORDER BY created_at DESC LIMIT 1', 'true');
SELECT tc('the same page reports the return and the period ends then', c(:'G'), $$SELECT (j->>'ended') || '/' || ((j->>'ended_at')::timestamptz - (j->>'started_at')::timestamptz > interval '9 minutes')::text FROM staff_idle_end(s1(), 0) j$$, 'true/true');
SELECT ta('the end is recorded as activity resumed', 'SELECT end_reason ' || :'last', 'resumed');
SELECT tc('ending again does nothing', c(:'G'), $$SELECT staff_idle_end(s1())->>'ended'$$, 'false');

-- 4. Idle and away never overlap and are never counted twice
SELECT tc('an idle period begins', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT tc('going to the background while idle starts an away period', c(:'G'), $$SELECT (j->>'recorded') || '/' || (j->>'kind') FROM staff_idle_begin('away', s1()) j$$, 'true/away');
SELECT ta('the idle period ended exactly where the away period began', $$SELECT (i.ended_at = a.started_at)::text || '/' || i.end_reason FROM staff_shift_idle_periods i, staff_shift_idle_periods a WHERE i.staff_id = gid() AND a.staff_id = gid() AND i.kind = 'idle' AND i.end_reason = 'switched' AND a.kind = 'away' AND a.ended_at IS NULL$$, 'true/switched');
SELECT ta('only one period is ever in progress', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL$$, '1');
SELECT tc('coming back ends the away period', c(:'G'), $$SELECT (j->>'ended') || '/' || (j->>'kind') FROM staff_idle_end(s1()) j$$, 'true/away');
SELECT ta('away periods end as "returned", kept apart from idle', $$SELECT kind || '/' || end_reason $$ || :'last', 'away/returned');
SELECT ta('no two periods of a shift overlap', $$SELECT count(*)::text FROM staff_shift_idle_periods x JOIN staff_shift_idle_periods y ON x.shift_id = y.shift_id AND x.id < y.id AND x.started_at < coalesce(y.ended_at, y.last_confirmed_at) AND y.started_at < coalesce(x.ended_at, x.last_confirmed_at)$$, '0');
SELECT tp('even a privileged insert cannot overlap an earlier period', $$INSERT INTO staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session) SELECT shift_id, staff_id, 'idle', started_at + interval '1 second', now(), 180, s1() FROM staff_shift_idle_periods WHERE staff_id = gid() AND ended_at - started_at > interval '1 minute' LIMIT 1 RETURNING 'inserted'$$, 'ERROR: Idle periods cannot overlap%');
SELECT tp('nor start before its shift', $$INSERT INTO staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session) SELECT id, staff_id, 'idle', clock_in - interval '1 minute', now(), 180, s1() FROM staff_shifts WHERE staff_id = gid() AND clock_out IS NULL RETURNING 'inserted'$$, 'ERROR: An idle period must lie inside its own shift%');
SELECT tp('nor arrive already finished', $$INSERT INTO staff_shift_idle_periods(shift_id, staff_id, kind, started_at, ended_at, end_reason, last_confirmed_at, threshold_seconds, client_session) SELECT id, staff_id, 'idle', now(), now(), 'resumed', now(), 180, s1() FROM staff_shifts WHERE staff_id = gid() AND clock_out IS NULL RETURNING 'inserted'$$, 'ERROR: An idle period starts open and never in the future%');

-- 5. A period whose end was never reported is flagged; an end time is never invented
SELECT tc('an idle period begins on one page', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT tc('a different page (the first was closed) cannot end it: it is flagged instead', c(:'G'), $$SELECT (j->>'ended') || '/' || (j->>'flagged') FROM staff_idle_end(s2()) j$$, 'false/true');
SELECT ta('the flagged period has no end time', 'SELECT (ended_at IS NULL)::text || ''/'' || flag_reason ' || :'last', 'true/session_lost');
SELECT tc('the timesheet shows it as incomplete', c(:'G'), 'SELECT p->>''status'' || ''/'' || coalesce(p->>''ended_at'', ''no end'') FROM staff_time_my_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p WHERE p->>''flag_reason'' = ''session_lost''', 'incomplete/no end');
SELECT tc('a new period cannot reach back over the flagged one', c(:'G'), $$SELECT ((j->>'started_at')::timestamptz >= (SELECT t_admin('SELECT max(last_confirmed_at)::text FROM staff_shift_idle_periods WHERE flagged_at IS NOT NULL'))::timestamptz)::text FROM staff_idle_begin('idle', s2(), 100000) j$$, 'true');
SELECT tc('a late end report can only shorten a period, never lengthen it', c(:'G'), $$SELECT ((j->>'ended_at') = (j->>'started_at'))::text FROM staff_idle_end(s2(), 999999) j$$, 'true');
SELECT tc('a period begins and its page then goes silent', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT ta('(rehearsal: its last confirmation was ten minutes ago)', $$UPDATE staff_shift_idle_periods SET started_at = now() - interval '20 minutes', last_confirmed_at = now() - interval '10 minutes' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'ok'$$, 'ok');
SELECT tc('the timesheet already reports it as incomplete, before anything stamps it', c(:'G'), 'SELECT string_agg(p->>''status'' || ''/'' || (p->>''flag_reason''), '','') FROM staff_time_my_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p WHERE p->>''flag_reason'' = ''no_signal''', 'incomplete/no_signal');
SELECT ta('(rehearsal: remember the shift row)', $$CREATE TABLE t_keep3 AS SELECT id, md5(s::text) h FROM staff_shifts s WHERE staff_id = gid() AND clock_out IS NULL; SELECT 'ok'$$, 'ok');
SELECT tc('the Admin clocks out', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT ta('clocking out flags the silent period and leaves its end empty', 'SELECT (ended_at IS NULL)::text || ''/'' || flag_reason ' || :'last', 'true/no_signal');
SELECT ta('the clock-out itself was recorded normally, at the moment asked', $$SELECT (clock_out IS NOT NULL AND clock_out > now() - interval '1 minute' AND adjusted_clock_out IS NULL)::text FROM staff_shifts WHERE id = (SELECT id FROM t_keep3)$$, 'true');
SELECT ta('idle periods changed nothing else on the shift row', $$SELECT (md5((SELECT s FROM (SELECT x.id, x.staff_id, x.staff_role, x.clock_in, NULL::timestamptz clock_out, x.adjusted_clock_in, x.adjusted_clock_out, x.adjusted_by, x.from_correction, x.created_at FROM staff_shifts x WHERE x.id = k.id) s)::text) = k.h)::text FROM t_keep3 k$$, 'true');
SELECT tc('recorded shift time is clock-out minus clock-in, with idle time not deducted', c(:'G'), 'SELECT (((j->>''clock_out'')::timestamptz - (j->>''clock_in'')::timestamptz) > interval ''59 minutes'')::text || ''/'' || jsonb_array_length(j->''idle_periods'')::text FROM staff_time_my_shifts(' || :'week' || ') j ORDER BY j->>''clock_in'' DESC LIMIT 1', 'true/6');
SELECT tc('nothing is recorded after clocking out', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'reason'$$, 'not_clocked_in');

-- 6. Breaks and clock-out close an open period; idle never overlaps a break
SELECT tc('the Admin clocks in again', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT ta('(rehearsal: that shift began two hours ago)', $$UPDATE staff_shifts SET clock_in = clock_in - interval '2 hours' WHERE staff_id = gid() AND clock_out IS NULL RETURNING 'ok'$$, 'ok');
SELECT tc('an idle period begins', c(:'G'), $$SELECT staff_idle_begin('idle', s1(), 60)->>'recorded'$$, 'true');
SELECT tc('the Admin starts a break', c(:'G'), $$SELECT (staff_break_start() ? 'started_at')::text$$, 'true');
SELECT ta('the idle period ended at the instant the break began', $$SELECT (p.ended_at = b.started_at)::text || '/' || p.end_reason FROM (SELECT * $$ || :'last' || $$) p, staff_shift_breaks b WHERE b.shift_id = p.shift_id AND b.ended_at IS NULL$$, 'true/break');
SELECT tc('no idle period can begin during a break', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'reason'$$, 'on_break');
SELECT tc('nor an away period', c(:'G'), $$SELECT staff_idle_begin('away', s1())->>'reason'$$, 'on_break');
SELECT tp('even a privileged insert cannot place idle time inside a break', $$INSERT INTO staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session) SELECT shift_id, staff_id, 'idle', now(), now(), 180, s1() FROM staff_shift_breaks WHERE staff_id = gid() AND ended_at IS NULL RETURNING 'inserted'$$, 'ERROR: An idle period cannot overlap a break%');
SELECT ta('(rehearsal: the break lasted thirty minutes)', $$WITH a AS (UPDATE staff_shift_breaks SET started_at = started_at - interval '30 minutes' WHERE staff_id = gid() AND ended_at IS NULL RETURNING shift_id), b AS (UPDATE staff_shift_idle_periods p SET started_at = p.started_at - interval '31 minutes', ended_at = p.ended_at - interval '30 minutes', last_confirmed_at = p.ended_at - interval '30 minutes' FROM a WHERE p.shift_id = a.shift_id RETURNING 1) SELECT count(*)::text FROM b$$, '1');
SELECT tc('the Admin ends the break', c(:'G'), $$SELECT (staff_break_end() ? 'ended_at')::text$$, 'true');
SELECT tc('an away period begins after the break, never reaching back into it', c(:'G'), $$SELECT ((j->>'started_at')::timestamptz >= (SELECT t_admin('SELECT max(ended_at)::text FROM staff_shift_breaks WHERE staff_id = gid()'))::timestamptz)::text FROM staff_idle_begin('away', s1(), 300) j$$, 'true');
SELECT tc('the Admin clocks out while that period is open', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT ta('the open period ended at the clock-out', $$SELECT (p.ended_at = s.clock_out)::text || '/' || p.end_reason FROM (SELECT * $$ || :'last' || $$) p JOIN staff_shifts s ON s.id = p.shift_id$$, 'true/clock_out');
SELECT ta('no idle or away period overlaps any break', $$SELECT count(*)::text FROM staff_shift_idle_periods p JOIN staff_shift_breaks b ON b.shift_id = p.shift_id AND p.started_at < b.ended_at AND b.started_at < coalesce(p.ended_at, p.last_confirmed_at)$$, '0');
SELECT ta('no period reaches outside its shift', $$SELECT count(*)::text FROM staff_shift_idle_periods p JOIN staff_shifts s ON s.id = p.shift_id WHERE p.started_at < s.clock_in OR coalesce(p.ended_at, p.last_confirmed_at) > coalesce(s.clock_out, now())$$, '0');
SELECT ta('confirmed idle never exceeds recorded shift time minus breaks', $$SELECT bool_and(idle <= worked)::text FROM (SELECT s.id, extract(epoch FROM s.clock_out - s.clock_in) - coalesce((SELECT sum(extract(epoch FROM b.ended_at - b.started_at)) FROM staff_shift_breaks b WHERE b.shift_id = s.id), 0) worked,
  coalesce((SELECT sum(extract(epoch FROM p.ended_at - p.started_at)) FROM staff_shift_idle_periods p WHERE p.shift_id = s.id AND p.kind = 'idle' AND p.ended_at IS NOT NULL), 0) idle FROM staff_shifts s WHERE s.staff_id = gid() AND s.clock_out IS NOT NULL) q$$, 'true');

-- 7. Records are permanent
SELECT tp('an idle period cannot be deleted, even with full database rights', $$DELETE FROM staff_shift_idle_periods WHERE staff_id = gid() RETURNING 'deleted'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tp('the idle table cannot be emptied', $$TRUNCATE staff_shift_idle_periods; SELECT 'emptied'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tp('a finished period cannot be edited', $$UPDATE staff_shift_idle_periods SET ended_at = ended_at - interval '1 minute' WHERE staff_id = gid() AND ended_at IS NOT NULL RETURNING 'edited'$$, 'ERROR: A finished idle period cannot be changed%');
SELECT tp('a flagged period cannot be given an end time afterwards', $$UPDATE staff_shift_idle_periods SET ended_at = now(), end_reason = 'resumed', flagged_at = NULL, flag_reason = NULL WHERE staff_id = gid() AND flagged_at IS NOT NULL RETURNING 'edited'$$, 'ERROR: A finished idle period cannot be changed%');
SELECT tp('the threshold history cannot be edited', $$UPDATE staff_time_idle_settings SET threshold_seconds = 60 RETURNING 'edited'$$, 'ERROR: A recorded setting cannot be changed%');
SELECT tp('or deleted', $$DELETE FROM staff_time_idle_settings RETURNING 'deleted'$$, 'ERROR: Timesheet records cannot be removed%');
SELECT tc('(an open period for the next check)', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text || (staff_idle_begin('idle', s1())->>'recorded')$$, 'truetrue');
SELECT tp('the start of a period in progress cannot be moved', $$UPDATE staff_shift_idle_periods SET started_at = started_at - interval '1 hour' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'edited'$$, 'ERROR: A recorded idle period cannot be rewritten%');
SELECT tp('nor can it be turned from idle into away', $$UPDATE staff_shift_idle_periods SET kind = 'away' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'edited'$$, 'ERROR: A recorded idle period cannot be rewritten%');
SELECT tp('nor ended in the future', $$UPDATE staff_shift_idle_periods SET ended_at = now() + interval '1 hour', end_reason = 'resumed' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'edited'$$, 'ERROR: An idle period cannot end in the future%');

-- 8. Who can see and do what
SELECT t('a signed-out visitor cannot report idle time', 'anon', NULL, $$SELECT staff_idle_begin('idle', s1())::text$$, 'ERROR: permission denied%');
SELECT t('a signed-out visitor cannot end a period', 'anon', NULL, $$SELECT staff_idle_end(s1())::text$$, 'ERROR: permission denied%');
SELECT tc('staff cannot read the idle table directly', c(:'G'), 'SELECT count(*)::text FROM staff_shift_idle_periods', 'ERROR: permission denied%');
SELECT tc('staff cannot write the idle table directly', c(:'G'), $$INSERT INTO staff_shift_idle_periods(shift_id, staff_id, kind, started_at, last_confirmed_at, threshold_seconds, client_session) VALUES (gen_random_uuid(), gid(), 'idle', now(), now(), 180, s1()) RETURNING 'inserted'$$, 'ERROR: permission denied%');
SELECT tc('the Owner cannot read the idle table directly either', c(:'O'), 'SELECT count(*)::text FROM staff_shift_idle_periods', 'ERROR: permission denied%');
SELECT tc('nobody can read the threshold history directly', c(:'O'), 'SELECT count(*)::text FROM staff_time_idle_settings', 'ERROR: permission denied%');
SELECT t('a signed-out visitor cannot read either table', 'anon', NULL, 'SELECT count(*)::text FROM staff_shift_idle_periods', 'ERROR: permission denied%');
SELECT tc('the internal closing step cannot be called from the browser', c(:'G'), $$SELECT staff_time_idle_close(gen_random_uuid(), 'clock_out')::text$$, 'ERROR: permission denied%');
SELECT ta('row-level security is on and forced for both new tables, with no policy', $$SELECT string_agg(relname || ':' || relrowsecurity || relforcerowsecurity || (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname), ',' ORDER BY relname) FROM pg_class c WHERE relname IN ('staff_shift_idle_periods', 'staff_time_idle_settings')$$, 'staff_shift_idle_periods:truetrue0,staff_time_idle_settings:truetrue0');
SELECT ta('browsers hold no right on either new table', $$SELECT count(*)::text FROM information_schema.table_privileges WHERE table_name IN ('staff_shift_idle_periods', 'staff_time_idle_settings') AND grantee IN ('anon', 'authenticated', 'PUBLIC')$$, '0');
SELECT tc('another Admin''s own timesheet contains none of this Admin''s periods', c(:'A'), 'SELECT coalesce(sum(jsonb_array_length(j->''idle_periods'')), 0)::text FROM staff_time_my_shifts(' || :'week' || ') j', '0');
SELECT tc('an Admin cannot open the company-wide view', c(:'A'), 'SELECT count(*)::text FROM owner_time_shifts(' || :'week' || ')', 'ERROR: Owner access required%');
SELECT tc('a Moderator cannot open the company-wide view', c(:'H'), 'SELECT count(*)::text FROM owner_time_shifts(' || :'week' || ')', 'ERROR: Owner access required%');
SELECT tc('a member cannot open any timesheet', c(:'U'), 'SELECT count(*)::text FROM staff_time_my_shifts(' || :'week' || ')', 'ERROR: Staff access required%');
SELECT tc('the Owner sees the Admin''s idle and away periods company-wide', c(:'O'), 'SELECT (sum(jsonb_array_length(j->''idle_periods'')) >= 9)::text FROM owner_time_shifts(' || :'week' || ') j WHERE j->>''staff_id'' = ''00000000-0000-0000-0000-000000000010''', 'true');
SELECT tc('the Owner''s view never includes which page reported a period', c(:'O'), 'SELECT bool_and(NOT (p ? ''client_session''))::text FROM owner_time_shifts(' || :'week' || ') j, jsonb_array_elements(j->''idle_periods'') p', 'true');
SELECT tc('an Admin cannot change the threshold', c(:'A'), 'SELECT owner_time_set_idle_threshold(600)::text', 'ERROR: Owner access required%');
SELECT tc('the Owner can', c(:'O'), $$SELECT owner_time_set_idle_threshold(300)->>'threshold_seconds'$$, '300');
SELECT tc('but not to an unreasonable value', c(:'O'), 'SELECT owner_time_set_idle_threshold(5)::text', 'ERROR: Choose a threshold between 1 and 60 minutes%');
SELECT ta('the earlier threshold stays on record', $$SELECT string_agg(threshold_seconds::text, ',' ORDER BY set_at) FROM staff_time_idle_settings$$, '180,300');
SELECT tc('a period that began under 3 minutes keeps saying so', c(:'G'), $$SELECT (staff_idle_end(s1())->>'ended')$$, 'true');
SELECT ta('(its threshold)', 'SELECT threshold_seconds::text ' || :'last', '180');
SELECT tc('a period that begins now carries the new threshold', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT ta('(its threshold)', 'SELECT threshold_seconds::text ' || :'last', '300');
SELECT tc('the Owner returns the threshold to 3 minutes', c(:'O'), $$SELECT owner_time_set_idle_threshold(180)->>'threshold_seconds'$$, '180');

-- 9. Earlier shifts are not presented as "no idle time"
SELECT tc('shifts from before idle collection are marked as not monitored, with no periods', c(:'O'), 'SELECT bool_and(NOT (j->>''idle_monitored'')::boolean AND jsonb_array_length(j->''idle_periods'') = 0)::text FROM owner_time_shifts(' || :'week' || ') j WHERE j->>''staff_id'' NOT IN (''00000000-0000-0000-0000-000000000010'', ''00000000-0000-0000-0000-000000000011'')', 'true');
SELECT ta('no period exists for anyone who never reported one', $$SELECT count(*)::text FROM staff_shift_idle_periods WHERE staff_id <> gid()$$, '0');

-- 10. The rest of timekeeping still works with idle periods present
SELECT tc('the Admin clocks out', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
SELECT ta('(rehearsal: count the periods before a correction)', $$CREATE TABLE t_keep2 AS SELECT md5(string_agg(p::text, '|' ORDER BY p.id)) h FROM staff_shift_idle_periods p; SELECT 'ok'$$, 'ok');
SELECT tc('the Admin asks for a correction to a shift that has idle periods', c(:'G'), 'SELECT (staff_time_request_correction((SELECT (j->>''id'')::uuid FROM staff_time_my_shifts(' || :'week' || ') j ORDER BY j->>''clock_in'' LIMIT 1), now() - interval ''3 hours'', now() - interval ''2 hours'', ''Started earlier than I clocked in'') IS NOT NULL)::text', 'true');
SELECT tc('the Owner approves it', c(:'O'), $$SELECT owner_time_decide((SELECT (j->>'id')::uuid FROM owner_time_corrections('pending') j WHERE j->>'staff_id' = '00000000-0000-0000-0000-000000000010'), true, NULL)->>'ok'$$, 'true');
SELECT ta('the correction changed no idle period', $$SELECT (md5(string_agg(p::text, '|' ORDER BY p.id)) = (SELECT h FROM t_keep2))::text FROM staff_shift_idle_periods p$$, 'true');
SELECT tc('the Owner acknowledges the updated notice and keeps time as before', c(:'O'), $$SELECT (staff_clock_in() ? 'clock_in')::text FROM (SELECT staff_time_acknowledge(2)) a$$, 'true');
SELECT tc('the Owner''s own idle period is recorded under the same rules', c(:'O'), $$SELECT staff_idle_begin('idle', s2())->>'recorded'$$, 'true');
SELECT tc('the Owner starts and ends a break and clocks out', c(:'O'), $$SELECT (staff_clock_out() ? 'clock_out')::text FROM (SELECT staff_break_start()) a, (SELECT staff_break_end()) b$$, 'true');
SELECT tc('the per-minute interaction report still works', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text || staff_activity_ping(true)::text$$, 'truetrue');
SELECT tc('a shift that begins after idle collection started is marked as monitored', c(:'G'), 'SELECT j->>''idle_monitored'' FROM staff_time_my_shifts(' || :'week' || ') j WHERE j->>''clock_out'' IS NULL', 'true');
SELECT tc('and the Admin clocks out', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');

-- A connection gap cannot revive an incomplete interval, even when the same page resumes.
SELECT tc('the Admin starts another shift for the disconnected-session checks', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT tc('the Admin starts an idle period', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT ta('(rehearsal: the page has been silent for ten minutes)', $$UPDATE staff_shift_idle_periods SET started_at = now() - interval '20 minutes', last_confirmed_at = now() - interval '10 minutes' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'ok'$$, 'ok');
SELECT tc('a late heartbeat cannot revive the interval', c(:'G'), $$SELECT staff_idle_confirm(s1())::text$$, 'false');
SELECT ta('the incomplete interval still has no end timestamp', $$SELECT (ended_at IS NULL AND flagged_at IS NOT NULL)::text FROM staff_shift_idle_periods WHERE staff_id = gid() ORDER BY created_at DESC, started_at DESC LIMIT 1$$, 'true');
SELECT tc('the Admin may start a new interval after reconnection', c(:'G'), $$SELECT staff_idle_begin('idle', s1())->>'recorded'$$, 'true');
SELECT ta('(rehearsal: a second connectivity gap)', $$UPDATE staff_shift_idle_periods SET started_at = now() - interval '20 minutes', last_confirmed_at = now() - interval '10 minutes' WHERE staff_id = gid() AND ended_at IS NULL AND flagged_at IS NULL RETURNING 'ok'$$, 'ok');
SELECT tc('even the same page cannot assign an end after a missing-signal gap', c(:'G'), $$SELECT (j->>'ended') || '/' || (j->>'flagged') FROM staff_idle_end(s1()) j$$, 'false/true');
SELECT tc('the Admin clocks out normally after the gaps', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');

-- Exact page-event timestamps, including fractional seconds, are preserved rather than rounded to RPC receipt time.
SELECT tc('the Admin clocks in for event timestamp checks', c(:'G'), $$SELECT (staff_clock_in() ? 'clock_in')::text$$, 'true');
SELECT tc('a browser start timestamp is preserved exactly', c(:'G'), $$SELECT ((j->>'started_at')::timestamptz = now())::text FROM staff_idle_begin('idle', s1(), 0, now()) j$$, 'true');
SELECT tc('a browser resume timestamp is preserved exactly', c(:'G'), $$SELECT ((j->>'ended_at')::timestamptz = now())::text FROM staff_idle_end(s1(), 0, now()) j$$, 'true');
SELECT tc('a browser cannot backfill an idle period from the day before', c(:'G'), $$SELECT staff_idle_begin('idle', s1(), 0, now() - interval '1 day')::text$$, 'ERROR: Idle event timestamp is outside the accepted reporting window%');
SELECT tc('a browser cannot report a future period', c(:'G'), $$SELECT staff_idle_begin('idle', s1(), 0, now() + interval '1 hour')::text$$, 'ERROR: Idle event timestamp is outside the accepted reporting window%');
SELECT tc('the Admin clocks out after event timestamp checks', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text$$, 'true');
