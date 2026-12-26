select t('after the undo a fixture can be reopened', $$update orders set status = 'pending' where id = '00000000-0000-0000-0000-000000000203' returning status$$, 'pending');
select t('... and cancelling it sends the notice again, so the undo really restores the old rule', $$update orders set status = 'cancelled' where id = '00000000-0000-0000-0000-000000000203' returning status$$, 'cancelled');
select t('... one notice', $$select count(*)::text from notifications where body = 'Your order "Sandbox regression 203" was cancelled'$$, '1');
