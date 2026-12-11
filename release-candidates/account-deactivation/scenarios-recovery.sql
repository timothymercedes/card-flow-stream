\set B '''00000000-0000-0000-0000-0000000000b1'''
select t('switch-off: no new deactivation can be started', 'service', $$select account_deactivate('00000000-0000-0000-0000-0000000000a1')$$, 'ERROR: permission denied%');
select t('switch-off: the deactivated member and the whole record are kept', 'service', $$select (select count(*) from account_deactivations) || '/' || (select count(*) from account_deactivation_history)$$, '1/9');
select t('switch-off: member search finds deactivated accounts again, as before the package', :B, $$select count(*) from search_users('carla')$$, '1');
select t('switch-off: a deactivated member can still come back', 'service', $$select account_reactivate('00000000-0000-0000-0000-0000000000c1') ->> 'ok'$$, 'true');
select t('switch-off: every order, post, Story, suspension and follow is still exactly as it was', 'service', $$select t_records() = (select v from t_keep where k = 'records')$$, 'true');
