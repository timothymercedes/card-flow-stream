\set A '''00000000-0000-0000-0000-000000000011'''
\set B '''00000000-0000-0000-0000-000000000012'''
\set P '''00000000-0000-0000-0000-000000000013'''
\set U '''00000000-0000-0000-0000-000000000014'''
select t('a visitor sees the standard look for a store with nothing saved', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')::text$$, '{}');
select t('a visitor cannot read the records directly', 'anon', $$select count(*)::text from public.store_appearance$$, 'ERROR: permission denied%');
select t('a member cannot read the records directly', :A, $$select count(*)::text from public.store_appearance$$, 'ERROR: permission denied%');
select t('a member cannot write the records directly', :A, $$insert into public.store_appearance (seller_id, published) values ('00000000-0000-0000-0000-000000000011', '{"x":1}') returning 'ok'$$, 'ERROR: permission denied%');
select t('a visitor cannot save a look', 'anon', $$select public.store_appearance_save('{"look":{}}')::text$$, 'ERROR: permission denied%');
select t('a visitor cannot read an owner record', 'anon', $$select public.store_appearance_mine()::text$$, 'ERROR: permission denied%');
select t('an owner with nothing saved reads an empty record', :A, $$select public.store_appearance_mine()->>'draft' is null and public.store_appearance_mine()->>'published' = '{}' and (public.store_appearance_mine()->>'allowed')::boolean$$, 'true');
select t('a seller awaiting approval is told the store is not approved', :P, $$select public.store_appearance_save('{"look":{"template":"x"}}')::text$$, 'ERROR: STORE_NOT_APPROVED');
select t('a member who is not a seller is refused', :U, $$select public.store_appearance_save('{"look":{}}')::text$$, 'ERROR: STORE_NOT_APPROVED');
select t('a seller awaiting approval is shown as not allowed', :P, $$select public.store_appearance_mine()->>'allowed'$$, 'false');
select t('an approved seller saves a draft', :A, $$select public.store_appearance_save('{"look":{"template":"luxury"},"identity":{"bio":"Hello"}}')->'draft'->'look'->>'template'$$, 'luxury');
select t('the draft time is recorded', :A, $$select (public.store_appearance_mine()->>'draft_saved_at') is not null$$, 'true');
select t('a draft is not public', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')::text$$, '{}');
select t('a draft is not shown to another seller', :B, $$select coalesce(public.store_appearance_mine()->>'draft', 'none')$$, 'none');
select t('another member also sees only the public look', :B, $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')::text$$, '{}');
select t('the owner reads the draft back after signing in again', :A, $$select public.store_appearance_mine()->'draft'->'identity'->>'bio'$$, 'Hello');
select t('saving a newer draft replaces the older one', :A, $$select public.store_appearance_save('{"look":{"template":"minimal"}}')->'draft'->'look'->>'template'$$, 'minimal');
select t('publishing makes the look public and clears the draft', :A, $$select (public.store_appearance_save(null, '{"template":"minimal","colors":{"primary":"#d4af37"}}')->>'draft') is null$$, 'true');
select t('a visitor now sees the published look', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->'colors'->>'primary'$$, '#d4af37');
select t('a signed-in member sees the published look', :U, $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'$$, 'minimal');
select t('the publish time is recorded', :A, $$select (public.store_appearance_mine()->>'published_at') is not null$$, 'true');
select t('a later draft leaves the public look unchanged', :A, $$select public.store_appearance_save('{"look":{"template":"royal"}}')->'published'->>'template'$$, 'minimal');
select t('visitors still see the earlier published look', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'$$, 'minimal');
select t('discarding the draft keeps the published look', :A, $$select public.store_appearance_save(null)->'published'->>'template'$$, 'minimal');
select t('the discarded draft is gone', :A, $$select coalesce(public.store_appearance_mine()->>'draft','none')$$, 'none');
select t('one seller cannot change another store', :B, $$select public.store_appearance_save(null, '{"template":"bold"}')->'published'->>'template'$$, 'bold');
select t('the first store is untouched by the second seller', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'$$, 'minimal');
select t('each store has exactly one record', null, $$select count(*)::text from public.store_appearance$$, '2');
select t('a look that is not a settings object is refused', :A, $$select public.store_appearance_save('[1,2]'::jsonb)::text$$, 'ERROR: INVALID_APPEARANCE');
select t('a published look that is not a settings object is refused', :A, $$select public.store_appearance_save(null, '"x"'::jsonb)::text$$, 'ERROR: INVALID_APPEARANCE');
select t('an oversized draft is refused', :A, $$select public.store_appearance_save(jsonb_build_object('look', repeat('x', 70000)))::text$$, 'ERROR: APPEARANCE_TOO_LARGE');
select t('an oversized published look is refused', :A, $$select public.store_appearance_save(null, jsonb_build_object('a', repeat('x', 45000)))::text$$, 'ERROR: APPEARANCE_TOO_LARGE');
select t('the refused saves changed nothing', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'$$, 'minimal');
-- A store that loses approval stops showing its custom look, and gets it back unchanged when approved again.
update public.profiles set seller_status = 'suspended' where id = '00000000-0000-0000-0000-000000000011';
select t('a store that is no longer approved shows the standard look', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')::text$$, '{}');
select t('and its owner can no longer save', :A, $$select public.store_appearance_save('{"look":{}}')::text$$, 'ERROR: STORE_NOT_APPROVED');
update public.profiles set seller_status = 'approved' where id = '00000000-0000-0000-0000-000000000011';
select t('the saved look returns when the store is approved again', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-000000000011')->>'template'$$, 'minimal');
select t('an unknown store shows the standard look', 'anon', $$select public.store_appearance_public('00000000-0000-0000-0000-0000000000ff')::text$$, '{}');
select t('the internal approval check cannot be called by a member', :A, $$select public.store_appearance_allowed('00000000-0000-0000-0000-000000000012')::text$$, 'ERROR: permission denied%');
