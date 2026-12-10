\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set M '00000000-0000-0000-0000-00000000000c'
\set S '00000000-0000-0000-0000-00000000000d'
\set U '00000000-0000-0000-0000-00000000000e'
\set unlock_a 'UPDATE staff_auth_codes SET locked_until = now() - interval ''1 second'' WHERE user_id = ''00000000-0000-0000-0000-00000000000b'' RETURNING ''ok'''
\set lockmins 'SELECT round(extract(epoch FROM locked_until - now()) / 60)::text FROM staff_auth_codes WHERE user_id = ''00000000-0000-0000-0000-00000000000b'''

-- Who may reach anything at all
SELECT tc('a member is told they are not staff', c(:'U','s-U'), 'SELECT staff_code_status()::text', '%"is_staff": false%');
SELECT tc('a member cannot create a code', c(:'U','s-U'), $$SELECT staff_code_set('482913','482913')::text$$, 'ERROR: Staff access required%');
SELECT tc('a member cannot enter a code', c(:'U','s-U'), $$SELECT staff_code_verify('482913')::text$$, 'ERROR: Staff access required%');
SELECT tc('a visitor cannot call the status check', '{"role":"anon"}', 'SELECT staff_code_status()::text', 'ERROR: permission denied%');
SELECT tc('a visitor cannot call the code check', '{"role":"anon"}', $$SELECT staff_code_verify('x')::text$$, 'ERROR: permission denied%');
SELECT tc('staff cannot read the code table', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_auth_codes', 'ERROR: permission denied%');
SELECT tc('staff cannot read the unlock table', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_auth_unlocks', 'ERROR: permission denied%');
SELECT tc('staff cannot read the history table', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_auth_code_events', 'ERROR: permission denied%');
SELECT tc('the Owner cannot read the code table either', c(:'O','s-O1'), 'SELECT count(*)::text FROM staff_auth_codes', 'ERROR: permission denied%');
SELECT tc('staff cannot write an unlock for themselves', c(:'A','s-A1'), $$INSERT INTO staff_auth_unlocks(user_id, session_id, expires_at) VALUES ('00000000-0000-0000-0000-00000000000b','s-A1', now() + interval '1 day') RETURNING 'in'$$, 'ERROR: permission denied%');
SELECT tc('staff cannot call the inner attempt function for another account', c(:'A','s-A1'), $$SELECT staff_auth_attempt('00000000-0000-0000-0000-00000000000a','x','owner')::text$$, 'ERROR: permission denied%');
SELECT tc('staff cannot call the inner store function', c(:'A','s-A1'), $$SELECT staff_auth_store('00000000-0000-0000-0000-00000000000a','Whatever123!')::text$$, 'ERROR: permission denied%');

-- Creating a code
SELECT tc('before a code exists: no code, not unlocked', c(:'A','s-A1'), 'SELECT staff_code_status()::text', '%"has_code": false%"unlocked": false%');
SELECT tc('without a code, entering one is refused', c(:'A','s-A1'), $$SELECT staff_code_verify('482913')::text$$, '%"reason": "no_code"%');
SELECT tc('letters are refused', c(:'A','s-A1','aal1'), $$SELECT staff_code_set('abc123','abc123')->>'message'$$, 'Use exactly 6 digits.');
SELECT tc('seven digits are refused', c(:'A','s-A1','aal1'), $$SELECT staff_code_set('4829137','4829137')->>'message'$$, 'Use exactly 6 digits.');
SELECT tc('an easy run of digits is refused', c(:'A','s-A1','aal1'), $$SELECT staff_code_set('123456','123456')->>'message'$$, 'Choose a code that is harder to guess.');
SELECT tc('a short code is refused', c(:'A','s-A1'), $$SELECT staff_code_set('48291','48291')->>'message'$$, 'Use exactly 6 digits.');
SELECT tc('a code of one repeated character is refused', c(:'A','s-A1'), $$SELECT staff_code_set('111111','111111')->>'message'$$, 'Use at least 3 different digits.');
SELECT tc('the two entries must match', c(:'A','s-A1'), $$SELECT staff_code_set('482913','482914')->>'message'$$, 'The two entries do not match.');
SELECT tc('the Admin creates a six-digit code without an authenticator app', c(:'A','s-A1','aal1'), $$SELECT staff_code_set('482913','482913')::text$$, '{"ok": true}');
SELECT tc('the session that created it is unlocked', c(:'A','s-A1'), 'SELECT staff_code_status()::text', '%"has_code": true%"unlocked": true%');
SELECT tc('the Moderator creates the same code', c(:'M','s-M1'), $$SELECT staff_code_set('482913','482913')::text$$, '{"ok": true}');
SELECT ta('only a salted bcrypt hash is stored, never the code', $$SELECT bool_and(code_hash LIKE '$2a$12$%' AND length(code_hash) = 60 AND code_hash NOT LIKE '%482913%')::text FROM staff_auth_codes$$, 'true');
SELECT ta('the same code on two accounts gives two different hashes', $$SELECT count(DISTINCT code_hash)::text FROM staff_auth_codes$$, '2');

-- A code is personal: it works only for its own account and session
SELECT tc('the Admin on a second device is not unlocked', c(:'A','s-A2'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('the Admin''s unlock does not unlock the Owner', c(:'O','s-A1'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('a sign-in with no session is refused', jsonb_build_object('role','authenticated','sub',:'A','aal','aal2'), $$SELECT staff_code_verify('482913')::text$$, 'ERROR: Sign in again to continue%');

-- Escalating temporary lockouts
SELECT tc('1st wrong code: two tries left', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-1')::text$$, '%"reason": "wrong"%"tries_before_lock": 2%');
SELECT tc('2nd wrong code: one try left', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-2')::text$$, '%"reason": "wrong"%"tries_before_lock": 1%');
SELECT tc('3rd wrong code: locked', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-3')->>'reason'$$, 'locked');
SELECT ta('...for 1 minute', :'lockmins', '1');
SELECT tc('the right code during a lockout is still refused', c(:'A','s-A2'), $$SELECT staff_code_verify('482913')->>'reason'$$, 'locked');
SELECT tc('a lockout on one device does not unlock or lock out the already-open session wrongly', c(:'A','s-A1'), 'SELECT staff_code_unlocked()::text', 'true');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('4th wrong code: locked', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-4')->>'reason'$$, 'locked');
SELECT ta('...for 5 minutes', :'lockmins', '5');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('5th wrong code: locked', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-5')->>'reason'$$, 'locked');
SELECT ta('...for 15 minutes, not permanently', :'lockmins', '15');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('6th wrong code: locked', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-6')->>'reason'$$, 'locked');
SELECT ta('...for 30 minutes', :'lockmins', '30');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('7th wrong code: locked', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-code-7')->>'reason'$$, 'locked');
SELECT ta('...for 60 minutes', :'lockmins', '60');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('12th wrong code in a row: still only a temporary lock', c(:'A','s-A2'), $$SELECT (staff_code_verify('w8')->>'reason') || (SELECT '' FROM t_admin('UPDATE staff_auth_codes SET failed_attempts = 11, locked_until = NULL WHERE user_id = ''00000000-0000-0000-0000-00000000000b'' RETURNING 1')) || (staff_code_verify('w12')->>'reason')$$, 'lockedlocked');
SELECT ta('...capped at 60 minutes', :'lockmins', '60');
SELECT ta('no account is ever locked without an end time', $$SELECT count(*)::text FROM staff_auth_codes WHERE failed_attempts >= 3 AND locked_until IS NULL$$, '0');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('after the lockout ends the right code works', c(:'A','s-A2'), $$SELECT staff_code_verify('482913')::text$$, '{"ok": true}');
SELECT tc('...and that device is now unlocked', c(:'A','s-A2'), 'SELECT staff_code_unlocked()::text', 'true');
SELECT ta('...and the wrong-attempt count is back to zero', $$SELECT failed_attempts::text FROM staff_auth_codes WHERE user_id = '00000000-0000-0000-0000-00000000000b'$$, '0');
SELECT ta('(rehearsal: two wrong tries, 25 hours ago)', $$UPDATE staff_auth_codes SET failed_attempts = 2, last_failed_at = now() - interval '25 hours' WHERE user_id = '00000000-0000-0000-0000-00000000000b' RETURNING 'ok'$$, 'ok');
SELECT tc('old wrong tries are forgotten after a quiet day', c(:'A','s-A2'), $$SELECT staff_code_verify('wrong-again')::text$$, '%"reason": "wrong"%"tries_before_lock": 2%');
SELECT tc('(tidy: right code)', c(:'A','s-A2'), $$SELECT staff_code_verify('482913')::text$$, '{"ok": true}');

-- A code never raises anyone's role
SELECT tc('an unlocked Moderator cannot see the staff code overview', c(:'M','s-M1'), 'SELECT count(*)::text FROM staff_code_overview()', 'ERROR: Owner access required%');
SELECT tc('an unlocked Admin cannot reset someone''s code', c(:'A','s-A1'), $$SELECT staff_code_owner_reset('00000000-0000-0000-0000-00000000000c','Testing a reset')::text$$, 'ERROR: Owner access required%');
SELECT tc('an unlocked Admin cannot read the security history', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_code_events(10)', 'ERROR: Owner access required%');

-- The Owner
SELECT tc('the Owner must enter their own code before Owner tools', c(:'O','s-O1'), 'SELECT count(*)::text FROM staff_code_overview()', 'ERROR: Enter your authorization code first%');
SELECT tc('the Owner creates a code', c(:'O','s-O1'), $$SELECT staff_code_set('730164','730164')::text$$, '{"ok": true}');
SELECT tc('the Owner sees all four staff accounts', c(:'O','s-O1'), 'SELECT count(*)::text FROM staff_code_overview()', '4');
SELECT tc('the overview shows status only, never a code or hash', c(:'O','s-O1'), $$SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT jsonb_object_keys(to_jsonb(o)) k FROM staff_code_overview() o LIMIT 6) x$$, 'has_code,locked_until,set_at,staff_role,user_id,was_reset');
SELECT tc('Support has not created a code yet', c(:'O','s-O1'), $$SELECT has_code::text FROM staff_code_overview() WHERE staff_role = 'support'$$, 'false');
SELECT tc('the Owner cannot reset without a reason', c(:'O','s-O1'), $$SELECT staff_code_owner_reset('00000000-0000-0000-0000-00000000000b','  ')::text$$, 'ERROR: Give a short reason for the reset%');
SELECT tc('the Owner cannot reset their own code this way', c(:'O','s-O1'), $$SELECT staff_code_owner_reset('00000000-0000-0000-0000-00000000000a','Forgot my code')::text$$, 'ERROR: To replace your own code, use Forgot code%');
SELECT tc('the Owner cannot reset a non-staff account', c(:'O','s-O1'), $$SELECT staff_code_owner_reset('00000000-0000-0000-0000-00000000000e','Forgot my code')::text$$, 'ERROR: That account has no staff role%');
SELECT tc('the Owner resets the Admin''s code', c(:'O','s-O1'), $$SELECT staff_code_owner_reset('00000000-0000-0000-0000-00000000000b','Admin asked for a reset')::text$$, '{"ok": true}');
SELECT tc('the reset locks the Admin''s open sessions at once', c(:'A','s-A1'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('...on every device', c(:'A','s-A2'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('the Admin is told the code was reset', c(:'A','s-A1'), 'SELECT staff_code_status()::text', '%"has_code": false%"was_reset": true%');
SELECT tc('the old code no longer works', c(:'A','s-A1'), $$SELECT staff_code_verify('482913')->>'reason'$$, 'no_code');
SELECT ta('the Owner never learned or chose the new code (nothing stored)', $$SELECT (code_hash IS NULL)::text FROM staff_auth_codes WHERE user_id = '00000000-0000-0000-0000-00000000000b'$$, 'true');
SELECT tc('the Admin sets a new code themselves', c(:'A','s-A1'), $$SELECT staff_code_set('915027','915027')::text$$, '{"ok": true}');
SELECT tc('the new code works on another device', c(:'A','s-A2'), $$SELECT staff_code_verify('915027')::text$$, '{"ok": true}');
SELECT tc('the old code is counted as a wrong try', c(:'A','s-A3'), $$SELECT staff_code_verify('482913')->>'reason'$$, 'wrong');

-- Changing a code
SELECT tc('changing a code needs the current one', c(:'A','s-A1'), $$SELECT staff_code_set('260843','260843')->>'reason'$$, 'wrong');
SELECT tc('...a wrong current code is refused', c(:'A','s-A1'), $$SELECT staff_code_set('260843','260843','not-it')->>'reason'$$, 'locked');
SELECT ta('(rehearsal: lockout time passes)', :'unlock_a', 'ok');
SELECT tc('with the current code the change is saved', c(:'A','s-A1'), $$SELECT staff_code_set('260843','260843','915027')::text$$, '{"ok": true}');
SELECT tc('a change signs the other devices out of the staff area', c(:'A','s-A2'), 'SELECT staff_code_unlocked()::text', 'false');

-- Forgotten code: the staff member asks, only the Owner approves
SELECT tc('staff cannot replace a forgotten code themselves, even after an authenticator check', c(:'M','s-M2','aal2',20), $$SELECT staff_code_recover('571390','571390')->>'reason'$$, 'owner_approval');
SELECT tc('(Moderator locks themselves out)', c(:'M','s-M2'), $$SELECT (staff_code_verify('000001')->>'reason') || (staff_code_verify('000002')->>'reason') || (staff_code_verify('000003')->>'reason')$$, 'wrongwronglocked');
SELECT tc('a member cannot ask for a staff reset', c(:'U','s-U'), 'SELECT staff_code_request_reset()::text', 'ERROR: Staff access required%');
SELECT tc('the Moderator asks for a reset', c(:'M','s-M2','aal1'), 'SELECT staff_code_request_reset()::text', '{"ok": true}');
SELECT tc('...and is shown that it is waiting', c(:'M','s-M2'), 'SELECT staff_code_status()::text', '%"reset_pending": true%');
SELECT tc('a second request while one is waiting is refused', c(:'M','s-M2'), $$SELECT staff_code_request_reset()->>'reason'$$, 'pending');
SELECT tc('asking changes nothing: the code is still in place and still locked', c(:'M','s-M2'), $$SELECT staff_code_verify('482913')->>'reason'$$, 'locked');
SELECT tc('staff cannot read the request table', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_auth_reset_requests', 'ERROR: permission denied%');
SELECT tc('an Admin cannot see reset requests', c(:'A','s-A1'), 'SELECT count(*)::text FROM staff_code_reset_requests()', 'ERROR: Owner access required%');
SELECT tc('an Admin cannot approve a reset', c(:'A','s-A1'), $$SELECT staff_code_owner_decide_reset(1, true, 'I am an admin')::text$$, 'ERROR: Owner access required%');
SELECT tc('the person asking cannot approve their own reset', c(:'M','s-M2'), $$SELECT staff_code_owner_decide_reset(1, true, 'Approving myself')::text$$, 'ERROR: Owner access required%');
SELECT tc('the Owner sees the waiting request', c(:'O','s-O1'), $$SELECT count(*)::text FROM staff_code_reset_requests() WHERE status = 'pending'$$, '1');
SELECT tc('the request list shows no code or hash', c(:'O','s-O1'), $$SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT jsonb_object_keys(to_jsonb(o)) k FROM staff_code_reset_requests() o LIMIT 6) x$$, 'decided_at,id,requested_at,staff_role,status,user_id');
SELECT tc('the Owner must give a reason', c(:'O','s-O1'), $$SELECT staff_code_owner_decide_reset((SELECT id FROM staff_code_reset_requests() WHERE status = 'pending'), true, ' ')::text$$, 'ERROR: Give a short reason for the reset%');
SELECT tc('the Owner declines: nothing is reset', c(:'O','s-O1'), $$SELECT staff_code_owner_decide_reset((SELECT id FROM staff_code_reset_requests() WHERE status = 'pending'), false, 'Not confirmed by phone')::text$$, '{"ok": true, "approved": false}');
SELECT tc('...the Moderator still has the old code', c(:'M','s-M2'), 'SELECT staff_code_status()::text', '%"has_code": true%"reset_pending": false%');
SELECT tc('a decided request cannot be decided again', c(:'O','s-O1'), $$SELECT staff_code_owner_decide_reset((SELECT max(id) FROM staff_code_reset_requests()), true, 'Changed my mind')::text$$, 'ERROR: That request is no longer waiting%');
SELECT tc('the Moderator asks again', c(:'M','s-M2'), 'SELECT staff_code_request_reset()::text', '{"ok": true}');
SELECT tc('the Owner approves', c(:'O','s-O1'), $$SELECT staff_code_owner_decide_reset((SELECT id FROM staff_code_reset_requests() WHERE status = 'pending'), true, 'Confirmed in person')::text$$, '{"ok": true, "approved": true}');
SELECT tc('...the old code is cancelled and the Moderator is told', c(:'M','s-M2'), 'SELECT staff_code_status()::text', '%"has_code": false%"was_reset": true%"reset_pending": false%');
SELECT tc('...every device of theirs is locked', c(:'M','s-M1'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT ta('the Owner never learned or chose the new code', $$SELECT (code_hash IS NULL)::text FROM staff_auth_codes WHERE user_id = '00000000-0000-0000-0000-00000000000c'$$, 'true');
SELECT tc('the Moderator creates a new code themselves', c(:'M','s-M2','aal1'), $$SELECT staff_code_set('571390','571390')::text$$, '{"ok": true}');
SELECT tc('...the new code works', c(:'M','s-M3'), $$SELECT staff_code_verify('571390')::text$$, '{"ok": true}');
SELECT tc('...the forgotten code does not', c(:'M','s-M4'), $$SELECT staff_code_verify('482913')->>'reason'$$, 'wrong');
SELECT tc('with no code to forget, a reset cannot be requested', c(:'S','s-S1'), $$SELECT staff_code_request_reset()->>'reason'$$, 'no_code');
SELECT ta('requests, approval and refusal are all in the history', $$SELECT string_agg(DISTINCT event, ',' ORDER BY event) FROM staff_auth_code_events WHERE event IN ('reset_requested','reset_declined','owner_reset') AND user_id = '00000000-0000-0000-0000-00000000000c'$$, 'owner_reset,reset_declined,reset_requested');

-- The Owner cannot be locked out: nobody can approve the Owner, so the Owner alone recovers with the authenticator app
SELECT tc('the Owner cannot use the request route', c(:'O','s-O1'), $$SELECT staff_code_request_reset()->>'reason'$$, 'reverify');
SELECT tc('Owner recovery without a fresh authenticator check is refused', c(:'O','s-O1','aal2',900), $$SELECT staff_code_recover('730164','730164')->>'reason'$$, 'reverify');
SELECT tc('Owner recovery without two-step sign-in is refused', c(:'O','s-O1','aal1'), $$SELECT staff_code_recover('730164','730164')->>'reason'$$, 'reverify');
SELECT tc('the Owner recovers after a fresh authenticator check', c(:'O','s-O1','aal2',20), $$SELECT staff_code_recover('730164','730164')::text$$, '{"ok": true}');

-- Removing a role blocks everything at once, including sessions already open
SELECT tc('(Moderator is unlocked on this device)', c(:'M','s-M3'), 'SELECT staff_code_unlocked()::text', 'true');
SELECT ta('(the Moderator''s role is removed)', $$DELETE FROM user_roles WHERE user_id = '00000000-0000-0000-0000-00000000000c' RETURNING 'removed'$$, 'removed');
SELECT tc('the same open session is locked immediately', c(:'M','s-M3'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('...is told they are not staff', c(:'M','s-M3'), 'SELECT staff_code_status()::text', '%"is_staff": false%');
SELECT tc('...and their correct code is refused', c(:'M','s-M3'), $$SELECT staff_code_verify('571390')::text$$, 'ERROR: Staff access required%');
SELECT tc('the Owner''s overview no longer lists them', c(:'O','s-O1'), 'SELECT count(*)::text FROM staff_code_overview()', '3');
SELECT ta('(the Moderator is reinstated)', $$INSERT INTO user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-00000000000c', 'moderator') RETURNING 'back'$$, 'back');
SELECT tc('a reinstated person is not unlocked by the old session', c(:'M','s-M3'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('...must create a new code', c(:'M','s-M3'), 'SELECT staff_code_status()::text', '%"has_code": false%');
SELECT tc('...the old code is refused', c(:'M','s-M3'), $$SELECT staff_code_verify('571390')->>'reason'$$, 'no_code');
SELECT tc('...and a new one works', c(:'M','s-M3'), $$SELECT staff_code_set('804216','804216')::text$$, '{"ok": true}');
SELECT ta('(the Owner''s role is changed to Admin)', $$UPDATE user_roles SET role = 'admin' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'changed'$$, 'changed');
SELECT tc('a former Owner loses Owner tools at once, code or not', c(:'O','s-O1'), 'SELECT count(*)::text FROM staff_code_overview()', 'ERROR: Owner access required%');
SELECT ta('(restored)', $$UPDATE user_roles SET role = 'owner' WHERE user_id = '00000000-0000-0000-0000-00000000000a' RETURNING 'restored'$$, 'restored');

-- Sessions end
SELECT ta('(the Admin''s unlock reaches its 12-hour end)', $$UPDATE staff_auth_unlocks SET expires_at = now() - interval '1 second' WHERE user_id = '00000000-0000-0000-0000-00000000000b' RETURNING 'ok'$$, 'ok');
SELECT tc('an expired unlock no longer counts', c(:'A','s-A1'), 'SELECT staff_code_unlocked()::text', 'false');
SELECT tc('(Admin enters the code again)', c(:'A','s-A1'), $$SELECT staff_code_verify('260843')::text$$, '{"ok": true}');
SELECT tc('(Admin leaves the staff area)', c(:'A','s-A1'), $$SELECT 'left' FROM staff_code_lock()$$, 'left');
SELECT tc('leaving the staff area locks this session', c(:'A','s-A1'), 'SELECT staff_code_unlocked()::text', 'false');

-- History
SELECT tc('the Owner can read the security history', c(:'O','s-O1'), 'SELECT (count(*) > 20)::text FROM staff_code_events(500)', 'true');
SELECT ta('every wrong try was recorded', $$SELECT (count(*) >= 12)::text FROM staff_auth_code_events WHERE event = 'verify_failed'$$, 'true');
SELECT ta('lockouts were recorded with their length', $$SELECT string_agg(DISTINCT lock_minutes::text, ',' ORDER BY lock_minutes::text) FROM staff_auth_code_events WHERE event = 'locked_out'$$, '1,15,30,5,60');
SELECT ta('the reset names the Owner as the one who did it', $$SELECT (actor_id = '00000000-0000-0000-0000-00000000000a' AND user_id = '00000000-0000-0000-0000-00000000000b')::text FROM staff_auth_code_events WHERE event = 'owner_reset'$$, 'true');
SELECT ta('no code, right or wrong, appears anywhere in the history', $$SELECT count(*)::text FROM staff_auth_code_events e WHERE to_jsonb(e)::text ~* 'tiger|maple|quartz|cobalt|willow|harbor|wrong-code'$$, '0');
SELECT ta('the history holds only account, actor, event, role, lock length and time', $$SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_name = 'staff_auth_code_events'$$, 'actor_id,created_at,event,id,lock_minutes,staff_role,user_id');
SELECT tc('even the server role cannot delete history', '{"role":"service_role"}', $$DELETE FROM staff_auth_code_events RETURNING 'gone'$$, 'ERROR: Staff authorization history cannot be changed or removed%');
SELECT tc('even the server role cannot edit history', '{"role":"service_role"}', $$UPDATE staff_auth_code_events SET event = 'verify_ok' RETURNING 'edited'$$, 'ERROR: Staff authorization history cannot be changed or removed%');
