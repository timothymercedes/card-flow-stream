select mk_user('owner', now() - interval '200 days'); select mk_user('admin', now() - interval '100 days'); select mk_user('mod', now() - interval '90 days');
select mk_user('support', now() - interval '80 days'); select mk_user('founder', now() - interval '70 days'); select mk_user('member', now() - interval '60 days');
insert into public.user_roles (user_id, role) values (uid('owner'), 'owner'), (uid('admin'), 'admin'), (uid('mod'), 'moderator'), (uid('support'), 'support');

select ck('before anything is published a visitor reads no content', (public.site_content_public()->'content')::text, 'null');
select ck('a visitor may read the published content', has_function_privilege('anon', 'public.site_content_public()', 'execute'), true);
select ck('a member may read the published content', has_function_privilege('authenticated', 'public.site_content_public()', 'execute'), true);

-- direct access from a browser
select refused('visitor cannot read the content store', 'anon', 'select * from public.site_content_state');
select refused('member cannot read the content store', 'authenticated', 'select * from public.site_content_state');
select refused('member cannot write the content store', 'authenticated', $$update public.site_content_state set published = '{"x":1}'$$);
select refused('member cannot read published versions', 'authenticated', 'select * from public.site_content_versions');
select refused('member cannot add a version', 'authenticated', $$insert into public.site_content_versions (version, content, published_by) values (99, '{}', gen_random_uuid())$$);
select refused('member cannot read the change history', 'authenticated', 'select * from public.site_content_events');
select refused('member cannot save a draft directly', 'authenticated', format($$select public.site_content_save_draft(%L, '{"a":1}')$$, uid('owner')));
select refused('member cannot publish directly, even naming the Owner', 'authenticated', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('owner')));
select refused('visitor cannot publish directly', 'anon', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('owner')));
select refused('member cannot read the draft directly', 'authenticated', format('select public.site_content_read(%L)', uid('owner')));
select refused('member cannot restore directly', 'authenticated', format('select public.site_content_restore(%L, 1)', uid('owner')));
select refused('member cannot reset directly', 'authenticated', format('select public.site_content_reset_draft(%L)', uid('owner')));

-- through the server: only the Owner
select refused('Administrator cannot save a draft', 'service_role', format($$select public.site_content_save_draft(%L, '{"a":1}')$$, uid('admin')));
select refused('Administrator cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('admin')));
select refused('Administrator cannot read the draft', 'service_role', format('select public.site_content_read(%L)', uid('admin')));
select refused('Moderator cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('mod')));
select refused('Support cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('support')));
select refused('Founder cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('founder')));
select refused('member cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('member')));
select refused('nobody named cannot publish', 'service_role', $$select public.site_content_publish(null, '{"a":1}')$$);
select ck('refusals left nothing behind', (select count(*) from site_content_versions) + (select count(*) from site_content_events), 0::bigint);

-- the Owner's draft
set role service_role; select public.site_content_save_draft(uid('owner'), '{"brand":{"tagline":"Draft one"}}'); reset role;
select ck('the Owner saves a draft', (select draft->'brand'->>'tagline' from site_content_state), 'Draft one');
select ck('a draft is not shown to visitors', (public.site_content_public()->'content')::text, 'null');
select ck('saving a draft is recorded', (select count(*) from site_content_events where action = 'draft_saved' and actor = uid('owner')), 1::bigint);
select refused('content that is not a record is refused', 'service_role', format($$select public.site_content_save_draft(%L, '[1,2]')$$, uid('owner')));
select refused('oversized content is refused', 'service_role', format($$select public.site_content_save_draft(%L, jsonb_build_object('x', repeat('a', 500000)))$$, uid('owner')));
select ck('a refused draft leaves the earlier one', (select draft->'brand'->>'tagline' from site_content_state), 'Draft one');

-- publishing
set role service_role; select public.site_content_publish(uid('owner'), '{"brand":{"tagline":"Version one"}}', '  first  '); reset role;
select ck('publishing shows the content to visitors', public.site_content_public()->'content'->'brand'->>'tagline', 'Version one');
select ck('the first published version is number 1', (public.site_content_public()->>'version')::int, 1);
select ck('publishing clears the draft', (select draft is null from site_content_state), true);
select ck('the version is kept with its note', (select note from site_content_versions where version = 1), 'first');
set role service_role; select public.site_content_publish(uid('owner'), '{"brand":{"tagline":"Version two"}}'); reset role;
select ck('a second publish is number 2', (public.site_content_public()->>'version')::int, 2);
select ck('the earlier version is still kept', (select content->'brand'->>'tagline' from site_content_versions where version = 1), 'Version one');

-- reset
set role service_role; select public.site_content_save_draft(uid('owner'), '{"brand":{"tagline":"Unwanted"}}'); select public.site_content_reset_draft(uid('owner')); reset role;
select ck('reset removes the draft', (select draft is null from site_content_state), true);
select ck('reset leaves the published content', public.site_content_public()->'content'->'brand'->>'tagline', 'Version two');

-- restore
set role service_role; select public.site_content_restore(uid('owner'), 1); reset role;
select ck('restoring publishes the earlier content again', public.site_content_public()->'content'->'brand'->>'tagline', 'Version one');
select ck('a restore is a new version, never a rewrite', (select version || '/' || restored_from from site_content_versions order by version desc limit 1), '3/1');
select ck('every earlier version is still there', (select count(*) from site_content_versions), 3::bigint);
select refused('restoring a version that does not exist is refused', 'service_role', format('select public.site_content_restore(%L, 42)', uid('owner')));
select refused('Administrator cannot restore', 'service_role', format('select public.site_content_restore(%L, 1)', uid('admin')));
select refused('Administrator cannot open an old version', 'service_role', format('select public.site_content_version(%L, 1)', uid('admin')));

-- permanence
select refused('a published version cannot be rewritten, even by the server', 'service_role', $$update public.site_content_versions set content = '{}' where version = 1$$);
select refused('a published version cannot be removed, even by the server', 'service_role', 'delete from public.site_content_versions where version = 1');
select refused('the change history cannot be rewritten', 'service_role', $$update public.site_content_events set action = 'published'$$);
select refused('the change history cannot be removed', 'service_role', 'delete from public.site_content_events');
select refused('a published version cannot be rewritten by the database owner', 'postgres', $$update public.site_content_versions set content = '{}' where version = 1$$);
select refused('the content store cannot be emptied', 'postgres', 'delete from public.site_content_state');

-- the Owner's read and the history
select ck('the Owner reads versions newest first', (select public.site_content_read(uid('owner'))->'versions'->0->>'version'), '3');
select ck('the history lists every change', (select string_agg(action, ',' order by id) from site_content_events), 'draft_saved,published,published,draft_saved,draft_reset,restored');
select ck('every change names the Owner', (select count(*) from site_content_events where actor <> uid('owner')), 0::bigint);

-- losing the Owner role ends access at once
delete from public.user_roles where user_id = uid('owner');
select refused('a former Owner cannot publish', 'service_role', format($$select public.site_content_publish(%L, '{"a":1}')$$, uid('owner')));
select ck('visitors still read the last published content', public.site_content_public()->'content'->'brand'->>'tagline', 'Version one');
insert into public.user_roles (user_id, role) values (uid('owner'), 'owner');
