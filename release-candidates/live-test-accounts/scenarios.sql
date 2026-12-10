\set O '00000000-0000-0000-0000-00000000000a'
\set A '00000000-0000-0000-0000-00000000000b'
\set M '00000000-0000-0000-0000-00000000000c'
\set U '00000000-0000-0000-0000-00000000000e'
SELECT t('a visitor cannot read the list', 'anon', null, 'SELECT live_test_accounts_list()::text', 'ERROR: permission denied%');
SELECT t('a visitor cannot change the list', 'anon', null, $$SELECT live_test_account_set('Member_e', true)::text$$, 'ERROR: permission denied%');
SELECT t('a member cannot read the list', 'authenticated', :'U', 'SELECT live_test_accounts_list()::text', 'ERROR: Owner or Admin access required%');
SELECT t('a member cannot add themselves', 'authenticated', :'U', $$SELECT live_test_account_set('Member_e', true)::text$$, 'ERROR: Owner or Admin access required%');
SELECT t('a moderator cannot change the list', 'authenticated', :'M', $$SELECT live_test_account_set('Member_e', true)::text$$, 'ERROR: Owner or Admin access required%');
SELECT t('nobody reads the table directly, not even the Owner', 'authenticated', :'O', 'SELECT count(*)::text FROM live_test_accounts', 'ERROR: permission denied%');
SELECT t('nobody writes the table directly', 'authenticated', :'A', $$INSERT INTO live_test_accounts(user_id, added_by) VALUES ('00000000-0000-0000-0000-00000000000e','00000000-0000-0000-0000-00000000000b') RETURNING 'in'$$, 'ERROR: permission denied%');
SELECT t('nobody reads the history directly', 'authenticated', :'O', 'SELECT count(*)::text FROM live_test_account_events', 'ERROR: permission denied%');
SELECT t('the inner role check is not callable', 'authenticated', :'A', 'SELECT live_test_actor_role()', 'ERROR: permission denied%');
SELECT t('the list starts empty for the Owner', 'authenticated', :'O', $$SELECT jsonb_array_length(live_test_accounts_list()->'accounts')::text$$, '0');
SELECT t('the Owner adds an account by username', 'authenticated', :'O', $$SELECT live_test_account_set('@member_E', true)::text$$, '%"changed": true%');
SELECT t('adding it again changes nothing', 'authenticated', :'O', $$SELECT live_test_account_set('Member_e', true)::text$$, '%"changed": false%');
SELECT t('an Admin adds an account by its id', 'authenticated', :'A', $$SELECT live_test_account_set('00000000-0000-0000-0000-00000000000f', true)::text$$, '%"changed": true%');
SELECT t('the Owner is told when an Admin changes the list', 'service_role', null, $$SELECT count(*)::text FROM notifications WHERE user_id = '00000000-0000-0000-0000-00000000000a' AND body LIKE 'An Admin added%'$$, '1');
SELECT t('the Owner changing the list sends no notice to themselves', 'service_role', null, $$SELECT count(*)::text FROM notifications WHERE user_id = '00000000-0000-0000-0000-00000000000a'$$, '1');
SELECT t('an unknown name is reported, nothing added', 'authenticated', :'A', $$SELECT live_test_account_set('nobody_here', true)::text$$, '%"reason": "not_found"%');
SELECT t('the Admin sees both accounts with names and who added them', 'authenticated', :'A', $$SELECT string_agg((x->>'username') || '<' || (x->>'added_by'), ',') FROM jsonb_array_elements(live_test_accounts_list()->'accounts') x$$, 'Member_e<Member_a,Member_f<Member_b');
SELECT t('the Admin removes an account', 'authenticated', :'A', $$SELECT live_test_account_set('Member_e', false)::text$$, '%"changed": true%');
SELECT t('removing it again changes nothing', 'authenticated', :'A', $$SELECT live_test_account_set('Member_e', false)::text$$, '%"changed": false%');
SELECT t('one account is left', 'authenticated', :'O', $$SELECT jsonb_array_length(live_test_accounts_list()->'accounts')::text$$, '1');
SELECT t('the history holds every change, newest first', 'authenticated', :'O', $$SELECT (SELECT string_agg(h->>'action' || ':' || (h->>'actor_role'), ',') FROM jsonb_array_elements(live_test_accounts_list()->'history') h)$$, 'removed:admin,added:admin,added:owner');
SELECT t('the history cannot be edited, even by the service', 'service_role', null, $$UPDATE live_test_account_events SET action = 'removed' RETURNING 'x'$$, 'ERROR: Test account history cannot be changed');
SELECT t('the history cannot be deleted, even by the service', 'service_role', null, $$DELETE FROM live_test_account_events RETURNING 'x'$$, 'ERROR: Test account history cannot be changed');
SELECT t('the server (service) reads the list for the payment gate', 'service_role', null, 'SELECT count(*)::text FROM live_test_accounts', '1');
-- the limit of ten
INSERT INTO auth.users(id, email) SELECT ('00000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'x' || g || '@test.invalid' FROM generate_series(1, 10) g ON CONFLICT DO NOTHING;
INSERT INTO public.profiles(id, username) SELECT ('00000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'Extra_' || g FROM generate_series(1, 10) g ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username;
SELECT t('accounts 2 to 10 are accepted', 'authenticated', :'O', $$SELECT count(*) FILTER (WHERE (live_test_account_set('Extra_' || g, true)->>'changed') = 'true')::text FROM generate_series(1, 9) g$$, '9');
SELECT t('an eleventh account is refused', 'authenticated', :'O', $$SELECT live_test_account_set('Extra_10', true)::text$$, '%"reason": "limit"%');
-- a role taken away stops working at once
UPDATE public.user_roles SET role = 'user' WHERE user_id = :'A';
SELECT t('an Admin whose role was removed can no longer change the list', 'authenticated', :'A', $$SELECT live_test_account_set('Member_f', false)::text$$, 'ERROR: Owner or Admin access required%');
