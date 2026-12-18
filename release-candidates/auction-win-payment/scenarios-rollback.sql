select t('rollback restores the exact previous step', null, $$select md5(prosrc) from pg_proc where proname = 'finalize_auction_round'$$, (select v from t_keep where k = 'fn_before'));
select t('rollback keeps every order', null, $$select count(*)::text from orders where stream_id = '00000000-0000-0000-0000-00000000aaa2' or id = '00000000-0000-0000-0000-000000001079'$$, '2');
