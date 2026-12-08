SELECT t('security: visitors cannot run the release', NOT has_function_privilege('anon','public.release_accepted_offer(uuid,uuid,text,text)','EXECUTE'));
SELECT t('security: signed-in browsers cannot run the release', NOT has_function_privilege('authenticated','public.release_accepted_offer(uuid,uuid,text,text)','EXECUTE'));
SELECT t('security: the server can run the release', has_function_privilege('service_role','public.release_accepted_offer(uuid,uuid,text,text)','EXECUTE'));
SELECT t('rule: existing offer outcomes still allowed, unknown ones still refused', fails($$INSERT INTO offers(status) VALUES ('sold')$$) AND NOT fails($$INSERT INTO offers(status) VALUES ('rejected')$$));

SELECT reset_case('other_buyer');
SELECT t('another member cannot cancel the buyer''s offer', fails(format('SELECT release_accepted_offer(%L,%L,%L)', (SELECT offer FROM c), (SELECT other FROM c), 'buyer_cancelled')));
SELECT t('the seller cannot cancel it either', fails(format('SELECT release_accepted_offer(%L,%L,%L)', (SELECT offer FROM c), (SELECT seller FROM c), 'buyer_cancelled')));
SELECT t('a cancel with no buyer is refused', fails(format('SELECT release_accepted_offer(%L,NULL,%L)', (SELECT offer FROM c), 'buyer_cancelled')));
SELECT t('an unknown reason is refused', fails(format('SELECT release_accepted_offer(%L,%L,%L)', (SELECT offer FROM c), (SELECT buyer FROM c), 'whatever')));
SELECT t('nothing changed after the refused attempts', (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='accepted' AND (SELECT count(*) FROM orders)=1 AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer');

SELECT reset_case('cancel');
SELECT t('buyer cancel succeeds', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok')='true');
SELECT t('offer is marked cancelled', (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='cancelled');
SELECT t('the unpaid order is removed, so nothing can be charged', NOT EXISTS(SELECT 1 FROM orders WHERE id=(SELECT ord FROM c)));
SELECT t('listing is open again and not marked sold', (SELECT closed_at IS NULL AND closed_by IS NULL AND closed_winner_id IS NULL FROM listings WHERE id=(SELECT listing FROM c)));
SELECT t('original price $94.33, description and photos are untouched', (SELECT price=94.33 AND buy_now_price IS NULL AND description='Near mint' AND image_url='https://x/1.jpg' AND product_details='{"photos":["a","b"]}'::jsonb FROM listings WHERE id=(SELECT listing FROM c)));
SELECT t('buyer and seller each get one notice', (SELECT count(*) FROM notifications WHERE user_id=(SELECT buyer FROM c))=1 AND (SELECT count(*) FROM notifications WHERE user_id=(SELECT seller FROM c))=1);
SELECT t('a second cancel does nothing', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'reason')='not_accepted' AND (SELECT count(*) FROM notifications)=2);

SELECT reset_case('paid'); UPDATE orders SET payment_status='paid' WHERE id=(SELECT ord FROM c);
SELECT t('a paid offer cannot be cancelled', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'reason')='already_paid');
SELECT t('paid: order, offer and sold listing all unchanged', (SELECT payment_status FROM orders WHERE id=(SELECT ord FROM c))='paid' AND (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='accepted' AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer' AND (SELECT count(*) FROM notifications)=0);

SELECT reset_case('intent', true, 'pi_started');
SELECT t('a checkout that has started blocks the cancel until that payment is confirmed cancelled', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'reason')='payment_started');
SELECT t('a different payment than the one cancelled also blocks it', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled','pi_other')->>'reason')='payment_started');
SELECT t('the order and the hold are still in place after both refusals', (SELECT count(*) FROM orders)=1 AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer');
SELECT t('once that exact payment is confirmed cancelled, the cancel goes through', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled','pi_started')->>'ok')='true');

SELECT reset_case('no_order', false);
SELECT t('an accepted offer with no cart order yet can still be cancelled', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok')='true');
SELECT t('no order: the listing is open again', (SELECT closed_at IS NULL FROM listings WHERE id=(SELECT listing FROM c)));

SELECT reset_case('resold'); UPDATE listings SET closed_by='buy_now', closed_winner_id=(SELECT other FROM c) WHERE id=(SELECT listing FROM c);
SELECT t('a listing sold to someone else is never reopened', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'reason')='not_reserved');
SELECT t('resold: listing stays closed for the other buyer and the order is kept', (SELECT closed_at IS NOT NULL AND closed_by='buy_now' FROM listings WHERE id=(SELECT listing FROM c)) AND (SELECT count(*) FROM orders)=1);

SELECT reset_case('not_due'); UPDATE listings SET closed_at = now() - interval '29 minutes' WHERE id=(SELECT listing FROM c);
SELECT t('timed release at 29 minutes is refused', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='not_due');
SELECT t('29 minutes: offer still accepted, item still held, order kept, nobody notified', (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='accepted' AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer' AND (SELECT count(*) FROM orders)=1 AND (SELECT count(*) FROM notifications)=0);
SELECT t('the buyer can still cancel inside the 30 minutes', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok')='true');

SELECT reset_case('expired'); UPDATE listings SET closed_at = now() - interval '31 minutes' WHERE id=(SELECT listing FROM c);
SELECT t('timed release at 31 minutes goes through', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'ok')='true');
SELECT t('expired: listing price $94.33 unchanged and not marked sold', (SELECT price=94.33 AND closed_at IS NULL AND closed_by IS NULL AND closed_winner_id IS NULL FROM listings WHERE id=(SELECT listing FROM c)));
SELECT t('expired: offer marked expired, listing open, order removed, both told', (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='expired' AND (SELECT closed_at IS NULL FROM listings WHERE id=(SELECT listing FROM c)) AND (SELECT count(*) FROM orders)=0 AND (SELECT count(*) FROM notifications)=2);

SELECT reset_case('auction'); UPDATE listings SET is_auction=true, auction_status='sold_early', auction_ends_at=now()+interval '1 day' WHERE id=(SELECT listing FROM c);
SELECT t('an auction that closed early for the offer goes back to active', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok')='true');
SELECT t('auction: status is active again', (SELECT auction_status FROM listings WHERE id=(SELECT listing FROM c))='active');

SELECT reset_case('expired_paid'); UPDATE listings SET closed_at = now() - interval '45 minutes' WHERE id=(SELECT listing FROM c); UPDATE orders SET payment_status='paid' WHERE id=(SELECT ord FROM c);
SELECT t('timed release never touches a paid offer, however old', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='already_paid' AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer' AND (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='accepted');

SELECT reset_case('expired_intent', true, 'pi_open'); UPDATE listings SET closed_at = now() - interval '45 minutes' WHERE id=(SELECT listing FROM c);
SELECT t('timed release waits while a payment the server has not confirmed closed is recorded', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='payment_started' AND (SELECT count(*) FROM orders)=1);
SELECT t('timed release goes through once that payment is confirmed closed', (release_accepted_offer((SELECT offer FROM c),NULL,'expired','pi_open')->>'ok')='true');

SELECT reset_case('expired_resold'); UPDATE listings SET closed_at = now() - interval '45 minutes', closed_by='buy_now', closed_winner_id=(SELECT other FROM c) WHERE id=(SELECT listing FROM c);
SELECT t('timed release never reopens a listing that went to someone else', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='not_reserved' AND (SELECT closed_at IS NOT NULL FROM listings WHERE id=(SELECT listing FROM c)));

SELECT reset_case('relist'); UPDATE listings SET closed_at = now() - interval '31 minutes' WHERE id=(SELECT listing FROM c);
SELECT release_accepted_offer((SELECT offer FROM c),NULL,'expired');
INSERT INTO offers(listing_id,buyer_id,seller_id,amount,status) SELECT listing, other, seller, 50, 'pending' FROM c;
SELECT t('after release a different buyer can make a new offer and the old one stays expired', (SELECT count(*) FROM offers WHERE listing_id=(SELECT listing FROM c) AND status='pending')=1 AND (SELECT status FROM offers WHERE id=(SELECT offer FROM c))='expired');
SELECT t('a released offer cannot be released twice', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='not_accepted' AND (SELECT count(*) FROM notifications)=2);
