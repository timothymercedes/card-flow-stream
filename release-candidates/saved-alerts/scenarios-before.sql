\set S '''00000000-0000-0000-0000-0000000000a1'''
-- The two live defects, shown on the live steps before the package is applied.
select t('LIVE DEFECT: a seller''s new listing is refused when a member''s wishlist matches it', :S, $$insert into listings(seller_id, title, price) values (auth.uid(), 'Charizard holo', 45) returning 1$$, 'ERROR: Notification type wishlist_match is not allowed');
select t('LIVE DEFECT: that listing was not created', 'service', $$select count(*) from listings where title = 'Charizard holo'$$, '0');
select t('LIVE DEFECT: a saved-search match creates the listing but the alert is silently dropped', :S, $$with x as (insert into listings(seller_id, title, price) values (auth.uid(), 'Pikachu promo', 12) returning 1) select count(*) from x$$, '1');
select t('LIVE DEFECT: the saved-search member received nothing', 'service', $$select t_got('00000000-0000-0000-0000-0000000000c1')$$, '0');
