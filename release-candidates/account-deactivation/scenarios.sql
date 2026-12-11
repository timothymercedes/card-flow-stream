\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set D '''00000000-0000-0000-0000-0000000000d1'''
\set E '''00000000-0000-0000-0000-0000000000e1'''
\set H '''00000000-0000-0000-0000-000000000002'''
insert into t_keep values ('records', t_records());
-- Before anything happens.
select t('before: a member search finds the seller', :B, $$select count(*) from search_users('alice')$$, '1');
select t('before: the short member search finds the seller', :B, $$select count(*) from search_public_profiles('alice')$$, '1');
select t('before: a visitor sees the seller''s three items on sale and one ended auction', null, $$select count(*) filter (where auction_status = 'active') || '/' || count(*) from listings where seller_id = '00000000-0000-0000-0000-0000000000a1'$$, '3/4');
select t('before: nobody is deactivated', :B, $$select account_is_deactivated('00000000-0000-0000-0000-0000000000a1')$$, 'false');
-- A browser cannot deactivate or reactivate anyone, not even itself.
select t('a signed-in browser cannot run the deactivation step', :A, $$select account_deactivate('00000000-0000-0000-0000-0000000000a1')$$, 'ERROR: permission denied%');
select t('a visitor cannot run the deactivation step', null, $$select account_deactivate('00000000-0000-0000-0000-0000000000a1')$$, 'ERROR: permission denied%');
select t('a signed-in browser cannot run the reactivation step', :A, $$select account_reactivate('00000000-0000-0000-0000-0000000000a1')$$, 'ERROR: permission denied%');
select t('a signed-in browser cannot read the list of things to finish for someone', :B, $$select account_deactivation_blockers('00000000-0000-0000-0000-0000000000a1')$$, 'ERROR: permission denied%');
select t('a browser cannot write a deactivation row directly', :A, $$insert into account_deactivations(user_id) values ('00000000-0000-0000-0000-0000000000a1') returning 1$$, 'ERROR: permission denied%');
-- Things that must be finished first.
select t('a seller hosting a live show is told to end it first', 'service', $$select account_deactivate('00000000-0000-0000-0000-000000000001')::text$$, '{"ok": false, "blockers": ["live_show"]}');
select t('a seller whose auction has a bid must wait for it to end', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000f1')::text$$, '{"ok": false, "blockers": ["auction_with_bids"]}');
select t('the highest bidder in a running auction must wait', 'service', $$select account_deactivate('00000000-0000-0000-0000-000000000004')::text$$, '{"ok": false, "blockers": ["leading_bid"]}');
select t('a seller with a paid order not yet shipped must ship first', 'service', $$select account_deactivate('00000000-0000-0000-0000-000000000003')::text$$, '{"ok": false, "blockers": ["orders_to_ship"]}');
select t('none of those four was deactivated or recorded', 'service', $$select (select count(*) from account_deactivations) || '/' || (select count(*) from account_deactivation_history)$$, '0/0');
select t('a shipped order, a cancelled order, an ended auction and a purchase still on its way do not stop the seller', 'service', $$select account_deactivation_blockers('00000000-0000-0000-0000-0000000000a1')::text$$, '{}');
-- Deactivate A.
select t('the seller deactivates: three items on sale are hidden', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000a1', '  taking a break  ')::text$$, '{"ok": true, "already": false, "listings_hidden": 3}');
select t('asking again changes nothing', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000a1')::text$$, '{"ok": true, "already": true}');
select t('exactly one record of it exists, with the reason trimmed', 'service', $$select (select count(*) from account_deactivation_history) || '/' || (select reason from account_deactivations)$$, '1/taking a break');
select t('anyone can see the account is deactivated', null, $$select account_is_deactivated('00000000-0000-0000-0000-0000000000a1')$$, 'true');
select t('the member reads their own deactivation', :A, $$select count(*) from account_deactivations$$, '1');
select t('another member cannot read it or its history', :B, $$select (select count(*) from account_deactivations) || '/' || (select count(*) from account_deactivation_history)$$, '0/0');
-- Hidden from discovery and social visibility.
select t('member search no longer finds the account', :B, $$select count(*) from search_users('alice')$$, '0');
select t('short member search no longer finds the account', :B, $$select count(*) from search_public_profiles('alice')$$, '0');
select t('searches still find everyone else', :B, $$select count(*) from search_users('shop')$$, '5');
select t('a visitor sees none of the seller''s items on sale; the ended auction stays as a record', null, $$select count(*) filter (where auction_status = 'active') || '/' || count(*) from listings where seller_id = '00000000-0000-0000-0000-0000000000a1'$$, '0/1');
select t('a member sees none of the seller''s posts, others'' posts stay', :B, $$select count(*) filter (where user_id = '00000000-0000-0000-0000-0000000000a1') || '/' || count(*) from posts$$, '0/1');
select t('a follower sees none of the seller''s Stories', :B, $$select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1'$$, '0');
select t('a visitor sees none of the seller''s posts or Stories', null, $$select (select count(*) from posts where user_id = '00000000-0000-0000-0000-0000000000a1') || '/' || (select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1')$$, '0/0');
select t('the member still sees their own posts, Stories and items', :A, $$select (select count(*) from posts where user_id = auth.uid()) || '/' || (select count(*) from stories where user_id = auth.uid()) || '/' || (select count(*) from listings where seller_id = auth.uid())$$, '2/1/5');
select t('the Owner still sees the posts and Stories (moderation evidence)', :H, $$select (select count(*) from posts where user_id = '00000000-0000-0000-0000-0000000000a1') || '/' || (select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1')$$, '2/1');
-- Records and obligations are kept.
select t('the buyer still reads their order from the deactivated seller', :C, $$select count(*) from orders where seller_id = '00000000-0000-0000-0000-0000000000a1'$$, '2');
select t('the deactivated member still reads their own orders, bought and sold', :A, $$select count(*) from orders$$, '3');
select t('no order, post, Story, suspension, follow or item detail changed', 'service', $$select t_records() = (select v from t_keep where k = 'records')$$, 'true');
select t('the item the member had hidden themselves is not on the list to restore', 'service', $$select cardinality(hidden_listing_ids) || '/' || ('00000000-0000-0000-0000-00000000a003' = any(hidden_listing_ids)) from account_deactivations$$, '3/false');
select t('the permanent record cannot be changed', 'service', $$update account_deactivation_history set note = 'x' returning 1$$, 'ERROR: The deactivation record is permanent');
select t('the permanent record cannot be removed', 'service', $$delete from account_deactivation_history returning 1$$, 'ERROR: The deactivation record is permanent');
-- Reactivate A.
select t('the seller comes back: the three items return to sale', 'service', $$select account_reactivate('00000000-0000-0000-0000-0000000000a1')::text$$, '{"ok": true, "already": false, "listings_restored": 3, "listings_kept_hidden": false}');
select t('asking again changes nothing', 'service', $$select account_reactivate('00000000-0000-0000-0000-0000000000a1')::text$$, '{"ok": true, "already": true}');
select t('the item the member had hidden themselves stays hidden', 'service', $$select visibility from listings where id = '00000000-0000-0000-0000-00000000a003'$$, 'private');
select t('search, items, posts and Stories are back for everyone', :B, $$select (select count(*) from search_users('alice')) || '/' || (select count(*) from listings where seller_id = '00000000-0000-0000-0000-0000000000a1') || '/' || (select count(*) from posts where user_id = '00000000-0000-0000-0000-0000000000a1') || '/' || (select count(*) from stories where user_id = '00000000-0000-0000-0000-0000000000a1')$$, '1/4/2/1');
select t('both steps are on the permanent record', 'service', $$select string_agg(action, ',' order by id) from account_deactivation_history$$, 'deactivated,reactivated');
-- Enforcement is never bypassed.
select t('a suspended seller can deactivate', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000d1')::text$$, '{"ok": true, "already": false, "listings_hidden": 1}');
select t('the suspension is still active while deactivated', 'service', $$select is_user_suspended('00000000-0000-0000-0000-0000000000d1')$$, 'true');
select t('reactivating a suspended seller leaves the item hidden', 'service', $$select account_reactivate('00000000-0000-0000-0000-0000000000d1')::text$$, '{"ok": true, "already": false, "listings_restored": 0, "listings_kept_hidden": true}');
select t('the suspension is unchanged after coming back', 'service', $$select is_user_suspended('00000000-0000-0000-0000-0000000000d1') || '/' || (select visibility from listings where id = '00000000-0000-0000-0000-00000000d001')$$, 'true/private');
select t('a seller under a selling limit deactivates and comes back: the item is not returned to sale', 'service', $$select (account_deactivate('00000000-0000-0000-0000-0000000000e1') ->> 'ok') || '/' || (account_reactivate('00000000-0000-0000-0000-0000000000e1') ->> 'listings_kept_hidden')$$, 'true/true');
select t('that item is still hidden', 'service', $$select visibility from listings where id = '00000000-0000-0000-0000-00000000e001'$$, 'private');
select t('the selling limit itself is unchanged', 'service', $$select selling_restricted_until > now() from profiles where id = '00000000-0000-0000-0000-0000000000e1'$$, 'true');
select t('when a selling rule refuses the item on the way back, the member is still reactivated', 'service', $$select (account_deactivate('00000000-0000-0000-0000-0000000000b1') ->> 'listings_hidden') || '/' || (account_reactivate('00000000-0000-0000-0000-0000000000b1') ->> 'listings_kept_hidden')$$, '1/true');
select t('and the refused item stays hidden, with the reason on the record', 'service', $$select account_is_deactivated('00000000-0000-0000-0000-0000000000b1') || '/' || (select visibility from listings where id = '00000000-0000-0000-0000-00000000b001') || '/' || (select note from account_deactivation_history where user_id = '00000000-0000-0000-0000-0000000000b1' and action = 'reactivated')$$, 'false/private/Items stay hidden: Seller is not allowed%');
select t('every order, post, Story, suspension and follow is still exactly as it was', 'service', $$select t_records() = (select v from t_keep where k = 'records')$$, 'true');
-- Left deactivated for the switch-off check in run.sh.
select t('one member stays deactivated for the switch-off check', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000c1') ->> 'ok'$$, 'true');
