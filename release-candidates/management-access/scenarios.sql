-- O owner 01, A admin 0a, B admin 0b, M moderator 0c, S support 0d, members 11 12 13.
\set O '''00000000-0000-0000-0000-000000000001'''
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set M '''00000000-0000-0000-0000-00000000000c'''
\set S '''00000000-0000-0000-0000-00000000000d'''
\set m1 '''00000000-0000-0000-0000-000000000011'''
\set m2 '''00000000-0000-0000-0000-000000000012'''
\set m3 '''00000000-0000-0000-0000-000000000013'''
-- Automatic management following
select t('F1 every member is followed by the Owner and both Administrators', :m1::uuid, $$select string_agg(username || ':' || role, ',' order by username) from management_followers('00000000-0000-0000-0000-000000000011')$$, 'admin_a:admin,admin_b:admin,owner:owner');
select t('F2 Moderators and Support are not management followers', :m2::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000012') where username in ('mod_m','support_s')$$, '0');
select t('F3 a member cannot read another member''s management connections', :m2::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000011')$$, '0');
select t('F4 an Administrator can read any member''s', :A::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000012')$$, '3');
select t('F5 a manager is not listed as following themself', :A::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-00000000000a') where username = 'admin_a'$$, '0');
select t('F6 follower count is unchanged: only the two personal follows count', :m1::uuid, $$select followers from get_follow_counts('00000000-0000-0000-0000-000000000011')$$, '2');
select t('F7 nothing was written to the follows table', null, $$select count(*) from follows$$, '2');
select t('F8 no follow notice was created by the management rule', null, $$select count(*) from notifications$$, '0');
select t('F9 the Administrator''s own personal follow is still there', null, $$select count(*) from follows where follower_id = '00000000-0000-0000-0000-00000000000a'$$, '1');
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000014'); insert into profiles (id, username) values ('00000000-0000-0000-0000-000000000014','newbie');
select t('F10 a newly registered member is connected at once', '00000000-0000-0000-0000-000000000014'::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000014')$$, '3');
insert into user_roles (user_id, role) values (:m2::uuid, 'admin');
select t('F11 a newly appointed Administrator is connected to existing members', :m1::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000011') where username = 'member2'$$, '1');
select t('F12 is_management_follow agrees', :m1::uuid, $$select is_management_follow('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011')$$, 'true');
delete from user_roles where user_id = :m2::uuid and role = 'admin';
select t('F13 losing the role removes the connection', :m1::uuid, $$select count(*) from management_followers('00000000-0000-0000-0000-000000000011') where username = 'member2'$$, '0');
select t('F14 the personal follow made before stays', null, $$select count(*) from follows where follower_id = '00000000-0000-0000-0000-000000000012'$$, '1');
insert into user_suspensions (user_id, type, reason, active) values (:B::uuid, 'suspension', 'review', true);
select t('F15 a suspended Administrator is disconnected', :m1::uuid, $$select string_agg(username, ',' order by username) from management_followers('00000000-0000-0000-0000-000000000011')$$, 'admin_a,owner');
select t('F16 guests cannot call it', null, $$select has_function_privilege('anon', 'management_followers(uuid)', 'execute')$$, 'false');
select t('F17 the manager list itself is not callable by members', null, $$select has_function_privilege('authenticated', 'management_follow_managers()', 'execute')$$, 'false');
select t('F18 the rule grants nothing: a manager still cannot read a member''s blocks', :A::uuid, $$select count(*) from user_blocks$$, '0');
-- Sessions end with the role or suspension
select t('P1 the suspended Administrator''s unlocked staff session ended', null, $$select count(*) from staff_auth_unlocks where user_id = '00000000-0000-0000-0000-00000000000b'$$, '0');
select t('P2 other staff sessions are untouched', null, $$select count(*) from staff_auth_unlocks$$, '2');
select t('P3 a suspended Administrator no longer passes the role check', null, $$select has_role('00000000-0000-0000-0000-00000000000b','admin')$$, 'false');
select run_as(:O::uuid, $$delete from user_roles where user_id = '00000000-0000-0000-0000-00000000000c' and role = 'moderator'$$);
select t('P4 removing a role ends that account''s unlocked sessions', null, $$select count(*) from staff_auth_unlocks where user_id = '00000000-0000-0000-0000-00000000000c'$$, '0');
select t('P5 and it is recorded in the administration history with who did it', null, $$select count(*) from admin_action_log where action = 'privileged_sessions_ended' and admin_id = '00000000-0000-0000-0000-000000000001' and subject_user_id = '00000000-0000-0000-0000-00000000000c'$$, '1');
select t('P6 the member account and profile remain', null, $$select count(*) from profiles where id = '00000000-0000-0000-0000-00000000000c'$$, '1');
select t('P7 the Owner role still cannot be removed', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'delete from user_roles where role = ''owner''')$$, 'ERROR');
insert into user_suspensions (user_id, type, reason, active) values (:m1::uuid, 'suspension', 'x', false);
select t('P8 an inactive suspension row ends nothing', null, $$select count(*) from staff_auth_unlocks$$, '1');
-- Official notices
select t('N1 an ordinary notice to a member who switched notices off is not delivered (unchanged)', null, $$select notify_user(_user_id => '00000000-0000-0000-0000-000000000013', _type => 'system', _category => 'system', _body => 'hello', _link => '/x') is null$$, 'true');
select t('N2 an official security notice still reaches their bell', :A::uuid, $$select notify_official('00000000-0000-0000-0000-000000000013', 'security', 'Please review your account security.', '/settings') is not null$$, 'true');
select t('N3 a case notice from Support reaches them', :S::uuid, $$select notify_official('00000000-0000-0000-0000-000000000013', 'case', 'We replied to your support ticket.', '/support') is not null$$, 'true');
select t('N4 the server can send one', null, $$select notify_official('00000000-0000-0000-0000-000000000013', 'official', 'Policy update.', '/legal') is not null$$, 'true');
select t('N5 a member cannot send official notices', :m1::uuid, $$select notify_official('00000000-0000-0000-0000-000000000012', 'official', 'fake', '/x')$$, 'ERROR');
select t('N6 a removed Moderator cannot', :M::uuid, $$select notify_official('00000000-0000-0000-0000-000000000012', 'official', 'fake', '/x')$$, 'ERROR');
select t('N7 a suspended Administrator cannot', :B::uuid, $$select notify_official('00000000-0000-0000-0000-000000000012', 'official', 'fake', '/x')$$, 'ERROR');
select t('N8 an unknown kind is refused', :A::uuid, $$select notify_official('00000000-0000-0000-0000-000000000012', 'marketing', 'buy now', '/x')$$, 'ERROR');
select t('N9 an outside link is refused by the existing notice rules', :A::uuid, $$select notify_official('00000000-0000-0000-0000-000000000012', 'official', 'x', 'https://evil.example')$$, 'ERROR');
select t('N10 three notices reached the muted member, with accepted kinds', null, $$select string_agg(type, ',' order by type) from notifications where user_id = '00000000-0000-0000-0000-000000000013'$$, 'announcement,support,warning');
select t('N11 each records the staff member who sent it', null, $$select count(*) from notifications where user_id = '00000000-0000-0000-0000-000000000013' and sender_id is not null$$, '2');
-- Staff still cannot be blocked (existing live rule, unchanged)
select t('B1 a member still cannot block a staff member', null, $$select run_as('00000000-0000-0000-0000-000000000011', 'insert into user_blocks (blocker_id, blocked_id) values (''00000000-0000-0000-0000-000000000011'', ''00000000-0000-0000-0000-00000000000a'')')$$, 'ERROR');
select t('B2 members can still block each other', null, $$select run_as('00000000-0000-0000-0000-000000000011', 'insert into user_blocks (blocker_id, blocked_id) values (''00000000-0000-0000-0000-000000000011'', ''00000000-0000-0000-0000-000000000012'')')$$, '1');
-- Records are kept
select t('R1 a Moderator-level account cannot delete a report', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'delete from moderation_reports')$$, 'ERROR');
select t('R2 a member cannot delete their own support ticket', null, $$select run_as('00000000-0000-0000-0000-000000000011', 'delete from support_tickets')$$, 'ERROR');
select t('R3 name history cannot be deleted', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'delete from username_history')$$, 'ERROR');
select t('R4 the administration history cannot be deleted, even by the Owner account', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'delete from admin_action_log')$$, 'ERROR');
select t('R5 restrictions cannot be deleted', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'delete from user_suspensions')$$, 'ERROR');
select t('R6 a report can still be resolved', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'update moderation_reports set status = ''resolved''')$$, '1');
update profiles set username = 'renamed1' where id = :m1::uuid;
select t('R7 a username change leaves the report, ticket and name history in place', null, $$select (select count(*) from moderation_reports) + (select count(*) from support_tickets) + (select count(*) from username_history)$$, '3');
select t('R8 the server can still remove a row for an approved retention purge', null, $$select run_as(null, 'delete from user_reports')$$, '0');
select t('R9 every record is still there', null, $$select (select count(*) from moderation_reports) || '/' || (select count(*) from support_tickets) || '/' || (select count(*) from username_history) || '/' || (select count(*) from user_suspensions)$$, '1/1/1/2');
-- Only the Owner changes staff (section 5)
select t('S1 an Administrator can no longer appoint a Moderator', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'select admin_assign_role(''00000000-0000-0000-0000-000000000012'',''moderator'')')$$, 'ERROR');
select t('S2 an Administrator can no longer appoint Support', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'select admin_assign_role(''00000000-0000-0000-0000-000000000012'',''support'')')$$, 'ERROR');
select t('S3 an Administrator cannot remove a Support role', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'select admin_remove_role(''00000000-0000-0000-0000-00000000000d'',''support'')')$$, 'ERROR');
select t('S4 an Administrator cannot make themself or anyone Owner', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'select admin_assign_role(''00000000-0000-0000-0000-00000000000a'',''owner'')')$$, 'ERROR');
select t('S5 a member cannot grant themself a role', null, $$select run_as('00000000-0000-0000-0000-000000000011', 'select admin_assign_role(''00000000-0000-0000-0000-000000000011'',''admin'')')$$, 'ERROR');
select t('S6 Support cannot grant a role', null, $$select run_as('00000000-0000-0000-0000-00000000000d', 'select admin_assign_role(''00000000-0000-0000-0000-000000000011'',''support'')')$$, 'ERROR');
select t('S7 no role was created by the refused attempts', null, $$select count(*) from user_roles where user_id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012')$$, '0');
select t('S8 the Owner appoints a Moderator', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'select admin_assign_role(''00000000-0000-0000-0000-000000000012'',''moderator'')')$$, '1');
select t('S9 and the role exists', null, $$select has_role('00000000-0000-0000-0000-000000000012','moderator')$$, 'true');
select t('S10 the Owner cannot appoint a second Owner', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'select admin_assign_role(''00000000-0000-0000-0000-000000000012'',''owner'')')$$, 'ERROR');
select t('S11 the Owner cannot change their own role through this step', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'select admin_assign_role(''00000000-0000-0000-0000-000000000001'',''admin'')')$$, 'ERROR');
select t('S12 a signed-in Administrator writing the table directly is refused', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'insert into user_roles (user_id, role) values (''00000000-0000-0000-0000-000000000011'',''admin'')')$$, 'ERROR');
select t('S13 a signed-in Administrator deleting a staff role directly is refused', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'delete from user_roles where user_id = ''00000000-0000-0000-0000-00000000000d''')$$, 'ERROR');
select t('S14 an Administrator cannot suspend a staff member', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'insert into user_suspensions (user_id, type, reason, active) values (''00000000-0000-0000-0000-00000000000d'',''suspension'',''x'',true)')$$, 'ERROR');
select t('S15 an Administrator can still suspend an ordinary member', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'insert into user_suspensions (user_id, type, reason, active) values (''00000000-0000-0000-0000-000000000014'',''suspension'',''x'',true)')$$, '1');
select t('S16 an Administrator cannot lift a staff member''''s suspension', null, $$select run_as('00000000-0000-0000-0000-00000000000a', 'update user_suspensions set active = false where user_id = ''00000000-0000-0000-0000-00000000000b''')$$, 'ERROR');
select t('S17 the Owner suspends a staff member', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'insert into user_suspensions (user_id, type, reason, active) values (''00000000-0000-0000-0000-00000000000d'',''suspension'',''review'',true)')$$, '1');
select t('S18 the suspended staff member has no staff role for the access-code step', null, $$select staff_auth_role('00000000-0000-0000-0000-00000000000d') is null$$, 'true');
select t('S19 an active staff member still has theirs', null, $$select staff_auth_role('00000000-0000-0000-0000-00000000000a')$$, 'admin');
select t('S20 the Owner still has theirs', null, $$select staff_auth_role('00000000-0000-0000-0000-000000000001')$$, 'owner');
select t('S21 the Owner removes the Moderator role', null, $$select run_as('00000000-0000-0000-0000-000000000001', 'select admin_remove_role(''00000000-0000-0000-0000-000000000012'',''moderator'')')$$, '1');
select t('S22 and it is gone', null, $$select has_role('00000000-0000-0000-0000-000000000012','moderator')$$, 'false');
select t('S23 the server can still create a role (no signed-in account)', null, $$select run_as(null, 'insert into user_roles (user_id, role) values (''00000000-0000-0000-0000-000000000014'',''user'')')$$, '1');
select t('S24 the earlier role history in the administration record is untouched', null, $$select count(*) from admin_action_log where action = 'privileged_sessions_ended'$$, '1');
