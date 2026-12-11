\set G '00000000-0000-0000-0000-000000000010'
\set O '00000000-0000-0000-0000-00000000000a'
\set week 'now() - interval ''7 days'', now() + interval ''1 day'''
SELECT tc('after the switch-off the activity report is closed', c(:'G'), $$SELECT staff_presence_beat(s1(), true)::text$$, 'ERROR: permission denied%');
SELECT tc('and so are new inactivity records through step 5', c(:'G'), $$SELECT staff_inactivity_begin('idle', s1())::text$$, 'ERROR: permission denied%');
SELECT tc('timesheets still open and still show every record', c(:'G'), 'SELECT (sum(jsonb_array_length(j->''idle_periods'')) > 5)::text FROM staff_time_my_shifts(' || :'week' || ') j', 'true');
SELECT tc('clocking in and out still works', c(:'G'), $$SELECT (staff_clock_out() ? 'clock_out')::text FROM (SELECT staff_clock_in()) a$$, 'true');
SELECT tc('the Owner still reads the explanations', c(:'O'), $$SELECT (count(*) >= 1)::text FROM owner_idle_reviews(NULL)$$, 'true');
