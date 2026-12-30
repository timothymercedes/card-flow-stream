-- Made-up orders only. No outside carrier/payment calls and no real members.
SELECT mk(20,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day',carrier_delivered_at=now()-interval '1 day' WHERE order_number='TEST-20';
SET ROLE authenticated;
SELECT me(1);
SELECT request_order_return('00000000-0000-4000-8000-000000000120','I changed my mind') AS r1 \gset
SELECT ok('buyer opens a return on a paid delivered order', (SELECT status FROM order_returns WHERE id=:'r1')='requested');
SELECT ok('the three-day deadline is stored from delivery', (SELECT request_deadline_at=order_delivered_at+interval '3 days' FROM order_returns WHERE id=:'r1'));
SELECT ok('the seller can read the request', (SELECT count(*) FROM order_returns WHERE id=:'r1')=1);
SELECT me(4);
SELECT ok('another member cannot read the request', (SELECT count(*) FROM order_returns WHERE id=:'r1')=0);
SELECT refused('another member cannot request it', $$SELECT request_order_return('00000000-0000-4000-8000-000000000120','not mine')$$, 'Only the buyer');
SELECT me(1);
SELECT refused('one open return per order', $$SELECT request_order_return('00000000-0000-4000-8000-000000000120','duplicate')$$, 'already open');
SELECT ok('routine request sends no staff alert', notices(10)=0 AND notices(11)=0 AND notices(3)=0);
SELECT me(2);
SELECT ok('seller approves their own sale', decide_order_return(:'r1','approved',NULL));
SELECT ok('approval is recorded', (SELECT status='approved' AND decided_by='00000000-0000-4000-8000-000000000002' AND decided_at IS NOT NULL FROM order_returns WHERE id=:'r1'));
SELECT ok('buyer is told the decision', notices(1)=1);
SELECT ok('a buyer cannot decide the return', NOT decide_order_return(:'r1','declined','mine'));
RESET ROLE;

-- Staff cannot enter a routine request. They may decide only after an explicit escalation.
SELECT mk(21,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day' WHERE order_number='TEST-21';
SET ROLE authenticated;
SELECT me(1);
SELECT request_order_return('00000000-0000-4000-8000-000000000121','Seller has not answered') AS r2 \gset
SELECT me(11,'yes');
SELECT refused('staff cannot decide a routine request', format($$SELECT decide_order_return('%s','approved',NULL)$$, :'r2'), 'The seller decides');
SELECT me(1);
SELECT ok('buyer can ask PullBid Live to step in', escalate_order_return(:'r2'));
SELECT ok('escalation tells owner and administrators once', notices(10)=1 AND notices(11)=1 AND notices(3)=1);
SELECT ok('a repeated escalation does not notify again', escalate_order_return(:'r2') AND notices(10)=1 AND notices(11)=1);
SELECT me(11,'yes');
SELECT ok('an unrelated administrator decides the escalated request', decide_order_return(:'r2','approved','Reviewed the messages'));
RESET ROLE;
SELECT ok('the staff decision is audited', (SELECT count(*) FROM admin_action_log WHERE action='order_return_approved' AND target_id=:'r2')=1);

-- Staff conflict of interest: an administrator who bought the order cannot decide it.
SELECT mk(22,3,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day' WHERE order_number='TEST-22';
SET ROLE authenticated;
SELECT me(3);
SELECT request_order_return('00000000-0000-4000-8000-000000000122','Wrong item') AS r3 \gset
SELECT ok('the buyer can escalate their own return', escalate_order_return(:'r3'));
SELECT me(3,'yes');
SELECT refused('staff cannot decide their own purchase', format($$SELECT decide_order_return('%s','approved','mine')$$, :'r3'), 'bought or sold');
RESET ROLE;

-- The three-day boundary and exclusions.
SELECT mk(23,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '4 days' WHERE order_number='TEST-23';
SET ROLE authenticated;
SELECT me(1);
SELECT refused('after three days the request is refused', $$SELECT request_order_return('00000000-0000-4000-8000-000000000123','too late')$$, '3-day return window');
RESET ROLE;
SELECT mk(24,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '3 days'+interval '1 minute' WHERE order_number='TEST-24';
SET ROLE authenticated;
SELECT me(1);
SELECT ok('inside the last minute of the window is allowed', request_order_return('00000000-0000-4000-8000-000000000124','Just inside the window') IS NOT NULL);
RESET ROLE;
SELECT mk(25,1,2,'awaiting_payment','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day' WHERE order_number='TEST-25';
SELECT mk(26,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day' WHERE order_number='TEST-26';
INSERT INTO order_pickup_details VALUES ('00000000-0000-4000-8000-000000000126');
SET ROLE authenticated;
SELECT me(1);
SELECT refused('unpaid orders cannot be returned', $$SELECT request_order_return('00000000-0000-4000-8000-000000000125','not paid')$$, 'Only a paid order');
SELECT refused('Local Pickup does not get a postal return label', $$SELECT request_order_return('00000000-0000-4000-8000-000000000126','pickup')$$, 'Local Pickup');
SELECT refused('a browser cannot write the return directly', format($$UPDATE order_returns SET status='approved' WHERE id='%s'$$, :'r1'), 'permission denied');
RESET ROLE;

-- Only the server writes the label, carrier tracking and confirmed refund.
SET ROLE service_role;
SELECT set_config('test.role','service_role',false);
SELECT ok('server claims the label purchase once', claim_order_return_label(:'r1'));
SELECT ok('a second claim cannot buy another label', NOT claim_order_return_label(:'r1'));
SELECT ok('server records the purchased return label', record_order_return_label(:'r1','shp_return1','trk_return1','https://example.test/return.pdf','USPS',475));
SELECT ok('label cost is stored separately', (SELECT label_postage_cents=475 AND status='label_ready' FROM order_returns WHERE id=:'r1'));
SELECT ok('carrier movement is recorded', record_order_return_tracking('shp_return1','trk_return1','in_transit',now())=:'r1');
SELECT ok('carrier delivery back to the seller is recorded', record_order_return_tracking('shp_return1','trk_return1','delivered',now())=:'r1');
SELECT ok('return delivery time is kept', (SELECT status='delivered' AND return_delivered_at IS NOT NULL FROM order_returns WHERE id=:'r1'));
SELECT ok('a confirmed refund is recorded once', record_order_return_refund(:'r1','re_return1',3265,true,NULL));
SELECT ok('the return closes with its actual refund amount', (SELECT status='refunded' AND refund_id='re_return1' AND refund_cents=3265 AND refunded_at IS NOT NULL FROM order_returns WHERE id=:'r1'));
SELECT ok('a repeated confirmed refund is a no-op', NOT record_order_return_refund(:'r1','re_return1',3265,true,NULL));
RESET ROLE;
SELECT ok('return refund notices are sent once',
  (SELECT count(*) FROM notifications WHERE user_id='00000000-0000-4000-8000-000000000001' AND body LIKE 'Your return refund of $32.65 for "Fixture item 20"%')=1
  AND (SELECT count(*) FROM notifications WHERE user_id='00000000-0000-4000-8000-000000000002' AND body='Return refund recorded for "Fixture item 20".')=1);
RESET ROLE;
SELECT ok('routine label and tracking never create staff alerts', notices(10)=2 AND notices(11)=2);

SELECT mk(27,1,2,'paid','delivered',NULL);
UPDATE orders SET delivered_at=now()-interval '1 day' WHERE order_number='TEST-27';
SET ROLE authenticated;
SELECT me(1);
SELECT request_order_return('00000000-0000-4000-8000-000000000127','Wrong item received') AS r27 \gset
SELECT me(2);
SELECT ok('seller may decline a routine return', decide_order_return(:'r27','declined','Seller disagrees'));
SELECT me(1);
SELECT ok('buyer may escalate a seller decline', escalate_order_return(:'r27'));
SELECT me(11,'yes');
SELECT ok('staff may decide the escalated seller decline', decide_order_return(:'r27','approved','Evidence reviewed'));
RESET ROLE;
SELECT ok('the earlier seller decision stays in history', (SELECT jsonb_array_length(decision_history)=2 AND decision_history->0->>'status'='declined' AND decision_history->1->>'status'='approved' FROM order_returns WHERE id=:'r27'));
