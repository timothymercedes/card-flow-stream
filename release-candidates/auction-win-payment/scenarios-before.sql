-- What happens today (the reason for the change).
select t_show('00000000-0000-0000-0000-00000000aaa1', '');
select t('today: the winner settles the round', '00000000-0000-0000-0000-0000000000b1', $$select (finalize_auction_round('00000000-0000-0000-0000-00000000aaa1')->>'ok')$$, 'true');
select t('today: the seller is told "Sold" before any payment', null, $$select body from notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and type = 'sale'$$, '%Sold%');
select t('today: a buyer can delete an unpaid auction win', '00000000-0000-0000-0000-0000000000b1', $$delete from orders where stream_id = '00000000-0000-0000-0000-00000000aaa1' returning 'deleted'$$, 'deleted');
delete from notifications; delete from direct_messages;
