\set seller '00000000-0000-0000-0000-0000000000a1'
\set admin '00000000-0000-0000-0000-0000000000a2'
select t('both providers start switched on', null, $$select string_agg(provider || '=' || enabled::text, ',' order by provider) from shipping_provider_settings$$, 'easypost=true,shippo=true');
select t('running the change twice keeps two rows', null, $$select count(*)::text from shipping_provider_settings$$, '2');
select t('a visitor cannot read the switches', 'anon', $$select count(*)::text from shipping_provider_settings$$, 'ERROR: permission denied%');
select t('a seller cannot read the switches', :'seller', $$select count(*)::text from shipping_provider_settings$$, 'ERROR: permission denied%');
select t('a seller cannot read the history', :'seller', $$select count(*)::text from shipping_provider_settings_history$$, 'ERROR: permission denied%');
select t('a browser cannot call the switch', :'seller', $$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'shippo', false, 'browser attempt')::text$$, 'ERROR: permission denied%');
select t('the server cannot write the table directly', null, $$update shipping_provider_settings set enabled = false returning 'changed'$$, 'ERROR: permission denied%');
select t('the server cannot write history directly', null, $$insert into shipping_provider_settings_history (provider, enabled, changed_by, reason) values ('shippo', false, '00000000-0000-0000-0000-0000000000c1', 'direct') returning 'added'$$, 'ERROR: permission denied%');
select t('an Admin is refused', null, $$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000a2', 'shippo', false, 'admin attempt')::text$$, 'ERROR: Only the Owner can change shipping providers.');
select t('a seller is refused', null, $$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000a1', 'shippo', false, 'seller attempt')::text$$, 'ERROR: Only the Owner can change shipping providers.');
select t('no actor is refused', null, $$select set_shipping_provider_enabled(null, 'shippo', false, 'nobody')::text$$, 'ERROR: Only the Owner can change shipping providers.');
select t('an unknown provider is refused', null, $$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'stamps', false, 'unknown provider')::text$$, 'ERROR: Unknown shipping provider.');
select t('a missing reason is refused', null, $$select set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'shippo', false, ' ')::text$$, 'ERROR: A reason of 3 to 300 characters is required.');
select t('refused attempts changed nothing', null, $$select string_agg(provider || '=' || enabled::text, ',' order by provider) from shipping_provider_settings$$, 'easypost=true,shippo=true');
select t('refused attempts left no history', null, $$select count(*)::text from shipping_provider_settings_history$$, '0');
select t('the Owner switches Shippo off', null, $$select coalesce(set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'shippo', false, 'Backup paused for a test')::text, 'done')$$, '%');
select t('only Shippo changed', null, $$select string_agg(provider || '=' || enabled::text, ',' order by provider) from shipping_provider_settings$$, 'easypost=true,shippo=false');
select t('the change is in the history with who and why', null, $$select provider || ':' || enabled::text || ':' || changed_by::text || ':' || reason from shipping_provider_settings_history$$, 'shippo:false:00000000-0000-0000-0000-0000000000c1:Backup paused for a test');
select t('the Owner switches Shippo back on', null, $$select coalesce(set_shipping_provider_enabled('00000000-0000-0000-0000-0000000000c1', 'shippo', true, 'Backup restored')::text, 'done')$$, '%');
select t('two history lines now exist', null, $$select count(*)::text from shipping_provider_settings_history$$, '2');
select t('existing orders, labels and tracking are unchanged', null, $$select (t_fp() = (select v from t_keep where k = 'orders_before'))::text$$, 'true');
