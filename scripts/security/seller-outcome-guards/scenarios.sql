\set ON_ERROR_STOP 1
CREATE FUNCTION public.expect_denied(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied: % (%)', label, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FAIL not denied: %', label;
END $$;
CREATE FUNCTION public.expect_true(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'PASS allowed: %', label; END $$;
GRANT EXECUTE ON FUNCTION public.expect_denied(text,text), public.expect_true(text,boolean) TO PUBLIC;
\set S '11111111-1111-1111-1111-111111111111'
\set B '22222222-2222-2222-2222-222222222222'
\set A '99999999-9999-9999-9999-999999999999'
INSERT INTO public.orders(id,buyer_id,seller_id,title,status) VALUES
 ('00000000-0000-0000-0000-0000000000a1',:'B',:'S','Shipped order','shipped'),
 ('00000000-0000-0000-0000-0000000000a2',:'B',:'S','Pending order','pending'),
 ('00000000-0000-0000-0000-0000000000a3',:'B',:'S','Envelope order','shipped'),
 ('00000000-0000-0000-0000-0000000000a4',:'B',:'S','Delivered order','delivered'),
 ('00000000-0000-0000-0000-0000000000a5',:'B',:'S','Admin-refunded order','shipped'),
 ('00000000-0000-0000-0000-0000000000a6',:'B',:'A','Admin is the seller','shipped');
INSERT INTO public.listings(id,seller_id,title,is_auction,starting_bid,current_bid) VALUES
 ('00000000-0000-0000-0000-0000000000b1',:'S','Auction no bids',true,5,5),
 ('00000000-0000-0000-0000-0000000000b2',:'S','Auction with bids',true,5,5),
 ('00000000-0000-0000-0000-0000000000b4',:'S','Auction with hidden bid',true,5,5);
INSERT INTO public.listings(id,seller_id,title,price,quantity) VALUES ('00000000-0000-0000-0000-0000000000b3',:'S','Fixed price x3',10,3);
INSERT INTO public.listing_bids(listing_id,user_id,amount,hidden_from) VALUES ('00000000-0000-0000-0000-0000000000b4',:'B',6,:'S');

-- A buyer places a real bid through the trusted routine.
SET ROLE authenticated; SELECT set_config('test.uid',:'B',false);
SELECT public.place_listing_bid('00000000-0000-0000-0000-0000000000b2', 8);
SELECT public.expect_true('real bid moves the current bid', (SELECT current_bid=8 AND top_bidder_id=:'B' FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b2'));

-- Seller, straight from the browser.
SELECT set_config('test.uid',:'S',false);
SELECT public.expect_denied('seller marks own order delivered', $$UPDATE public.orders SET status='delivered', delivered_at=now() WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller marks own order delivered (status only)', $$UPDATE public.orders SET status='delivered' WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller stamps delivered_at only', $$UPDATE public.orders SET delivered_at=now() WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller sets carrier status delivered', $$UPDATE public.orders SET shipping_status='delivered' WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller fakes a first carrier scan', $$UPDATE public.orders SET first_scan_at=now() WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller marks own order refunded', $$UPDATE public.orders SET status='refunded' WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller stamps refunded_at', $$UPDATE public.orders SET refunded_at=now() WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller writes a refunded amount', $$UPDATE public.orders SET refunded_amount=5 WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('seller undoes a delivered order', $$UPDATE public.orders SET status='shipped' WHERE id='00000000-0000-0000-0000-0000000000a4'$$);
UPDATE public.orders SET status='shipped', tracking_number='9400111899560000000000', carrier='USPS', shipped_at=now() WHERE id='00000000-0000-0000-0000-0000000000a2';
SELECT public.expect_true('seller still marks an order shipped with tracking', (SELECT status='shipped' AND tracking_number IS NOT NULL FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a2'));
UPDATE public.orders SET shipment_verification_code='abc' WHERE id='00000000-0000-0000-0000-0000000000a2';
SELECT public.expect_true('seller still records item verification', (SELECT shipment_verification_code='abc' FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a2'));

SELECT public.expect_denied('seller raises the current bid', $$UPDATE public.listings SET current_bid=500 WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller lowers the current bid', $$UPDATE public.listings SET current_bid=1 WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller wipes the current bid', $$UPDATE public.listings SET current_bid=NULL, starting_bid=NULL WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller changes starting bid after bids', $$UPDATE public.listings SET starting_bid=1 WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller changes the top bidder', $$UPDATE public.listings SET top_bidder_id='11111111-1111-1111-1111-111111111111' WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller clears the top bidder', $$UPDATE public.listings SET top_bidder_id=NULL WHERE id='00000000-0000-0000-0000-0000000000b2'$$);
SELECT public.expect_denied('seller resets bids hidden by a block', $$UPDATE public.listings SET starting_bid=1, current_bid=1 WHERE id='00000000-0000-0000-0000-0000000000b4'$$);
SELECT public.expect_denied('seller invents a bid on an auction with no bids', $$UPDATE public.listings SET current_bid=900 WHERE id='00000000-0000-0000-0000-0000000000b1'$$);
SELECT public.expect_denied('seller raises the sold count', $$UPDATE public.listings SET sold_count=50 WHERE id='00000000-0000-0000-0000-0000000000b3'$$);
SELECT public.expect_denied('seller marks a listing sold', $$UPDATE public.listings SET auction_status='sold' WHERE id='00000000-0000-0000-0000-0000000000b3'$$);
SELECT public.expect_denied('seller closes a listing with a winner', $$UPDATE public.listings SET closed_at=now(), closed_by='offer', closed_winner_id='22222222-2222-2222-2222-222222222222' WHERE id='00000000-0000-0000-0000-0000000000b3'$$);
SELECT public.expect_denied('seller inserts a listing with sales', $$INSERT INTO public.listings(seller_id,title,price,sold_count) VALUES ('11111111-1111-1111-1111-111111111111','x',5,40)$$);
SELECT public.expect_denied('seller inserts an auction with an inflated bid', $$INSERT INTO public.listings(seller_id,title,is_auction,starting_bid,current_bid) VALUES ('11111111-1111-1111-1111-111111111111','x',true,1,400)$$);
SELECT public.expect_denied('seller inserts a listing with a winner', $$INSERT INTO public.listings(seller_id,title,price,top_bidder_id) VALUES ('11111111-1111-1111-1111-111111111111','x',5,'22222222-2222-2222-2222-222222222222')$$);
INSERT INTO public.listings(id,seller_id,title,is_auction,starting_bid,current_bid) VALUES ('00000000-0000-0000-0000-0000000000b5',:'S','New auction',true,3,3);
INSERT INTO public.listings(id,seller_id,title,price) VALUES ('00000000-0000-0000-0000-0000000000b6',:'S','New fixed',9);
SELECT public.expect_true('seller still creates auction and fixed-price listings', (SELECT count(*)=2 FROM public.listings WHERE id IN ('00000000-0000-0000-0000-0000000000b5','00000000-0000-0000-0000-0000000000b6')));
UPDATE public.listings SET starting_bid=7, current_bid=7, title='Renamed' WHERE id='00000000-0000-0000-0000-0000000000b1';
SELECT public.expect_true('seller still edits starting bid before any bid', (SELECT current_bid=7 AND title='Renamed' FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b1'));
UPDATE public.listings SET title='Edited', price=12, quantity=5 WHERE id='00000000-0000-0000-0000-0000000000b3';
SELECT public.expect_true('seller still edits title, price and stock', (SELECT price=12 AND quantity=5 FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b3'));
UPDATE public.listings SET title='Bid auction renamed' WHERE id='00000000-0000-0000-0000-0000000000b2';
SELECT public.expect_true('seller still edits details of an auction with bids', (SELECT title='Bid auction renamed' AND current_bid=8 FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b2'));
UPDATE public.listings SET expires_at=now(), auction_status='cancelled' WHERE id='00000000-0000-0000-0000-0000000000b6';
UPDATE public.listings SET expires_at=now()+interval '30 days', auction_status='active' WHERE id='00000000-0000-0000-0000-0000000000b6';
SELECT public.expect_true('seller still removes and reposts a listing', (SELECT auction_status='active' FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b6'));

-- Trusted paths keep working.
RESET ROLE; SET ROLE service_role; SELECT set_config('test.uid','',false);
SELECT public.set_order_shipping_status('00000000-0000-0000-0000-0000000000a1','delivered');
SELECT public.expect_true('carrier tracking still delivers an order', (SELECT status='delivered' AND carrier_delivered_at IS NOT NULL FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a1'));
UPDATE public.orders SET status='refunded', refunded_at=now(), refunded_amount=10 WHERE id='00000000-0000-0000-0000-0000000000a2';
SELECT public.expect_true('confirmed refund path still records a refund', (SELECT status='refunded' FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a2'));
SELECT public.settle_paid_order('00000000-0000-0000-0000-0000000000b3');
SELECT public.expect_true('a paid sale still raises the sold count', (SELECT sold_count=1 AND auction_status='sold' FROM public.listings WHERE id='00000000-0000-0000-0000-0000000000b3'));
RESET ROLE; SET ROLE authenticated; SELECT set_config('test.uid',:'B',false);
SELECT public.confirm_envelope_received('00000000-0000-0000-0000-0000000000a3');
SELECT public.expect_true('buyer confirmation still delivers an order', (SELECT status='delivered' AND buyer_received_at IS NOT NULL FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a3'));
SELECT set_config('test.uid',:'A',false);
UPDATE public.orders SET status='refunded', admin_note='manual' WHERE id='00000000-0000-0000-0000-0000000000a5';
SELECT public.expect_true('admin tools on other sellers'' orders are unchanged', (SELECT status='refunded' FROM public.orders WHERE id='00000000-0000-0000-0000-0000000000a5'));
SELECT public.expect_denied('admin who is the seller cannot self-mark delivered', $$UPDATE public.orders SET status='delivered' WHERE id='00000000-0000-0000-0000-0000000000a6'$$);
SELECT set_config('test.uid',:'S',false);
SELECT public.expect_denied('seller reopens a sold listing', $$UPDATE public.listings SET auction_status='active' WHERE id='00000000-0000-0000-0000-0000000000b3'$$);
SELECT public.expect_denied('seller sets stock below sold', $$UPDATE public.listings SET quantity=0 WHERE id='00000000-0000-0000-0000-0000000000b3'$$);
RESET ROLE;
