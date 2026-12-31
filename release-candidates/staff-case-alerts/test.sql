CREATE FUNCTION public.open_notes(_n int) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM notifications WHERE dismissed_at IS NULL AND user_id = ('00000000-0000-4000-8000-0000000000'||lpad(to_hex(_n),2,'0'))::uuid $$;
CREATE FUNCTION public.ex(_n int) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT 'exception:'||id FROM order_staff_exceptions WHERE order_id = ('00000000-0000-4000-8000-0000000001'||lpad(_n::text,2,'0'))::uuid ORDER BY opened_at DESC LIMIT 1 $$;
CREATE FUNCTION public.cleared(_key text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) > 0 AND bool_and(s.cleared_at IS NOT NULL AND n.dismissed_at IS NOT NULL AND n.read) FROM staff_case_notices s JOIN notifications n ON n.id = s.notification_id WHERE s.case_key = _key $$;
-- 1. Only genuine cases alert staff, once each, by role.
SET ROLE service_role; SELECT ok('first run opens the five genuine cases', (order_exceptions_sweep()->>'opened')::int = 5); RESET ROLE;
SELECT ok('a normal paid order inside its ship-by time alerts nobody', cases(2) = 0);
SELECT ok('an ordinary failed payment alerts nobody', cases(12) = 0);
SELECT ok('an ordinary unpaid order alerts nobody', cases(4) = 0);
SELECT ok('owner and administrators get one bell notice per case', open_notes(10) = 5 AND open_notes(11) = 5 AND open_notes(3) = 5);
SELECT ok('each notice is tied to its case', (SELECT count(*) = 15 AND count(DISTINCT case_key) = 5 FROM staff_case_notices));
SELECT ok('support staff, who cannot act on these, get none', open_notes(12) = 0);
SELECT ok('an administrator with system notices off gets none', open_notes(13) = 0);
SELECT ok('buyers and sellers get no staff notice', open_notes(1) = 0 AND open_notes(2) = 0);
SET ROLE service_role; SELECT ok('a second run opens nothing', (order_exceptions_sweep()->>'opened')::int = 0); RESET ROLE;
SELECT ok('and repeats no notice', (SELECT count(*) FROM notifications) = 15);
SELECT ok('asking again for the same open case sends nothing', staff_case_notify(ex(1), ARRAY['owner','admin'], 'again', '/admin?tab=orders&filter=exceptions') = 0);
-- 2. Phone alerts are handed to the server once.
SET ROLE authenticated; SELECT me(11);
SELECT refused('a signed-in member or administrator cannot take phone alerts', $$SELECT * FROM staff_case_push_claim()$$, 'permission denied');
SELECT refused('nor read the alert records', $$SELECT count(*) FROM staff_case_notices$$, 'permission denied');
SELECT refused('nor send a staff alert', $$SELECT staff_case_notify('exception:00000000-0000-4000-8000-000000000001', ARRAY['owner'], 'x', '/x')$$, 'permission denied');
SELECT refused('nor clear one', $$SELECT staff_case_clear('exception:00000000-0000-4000-8000-000000000001')$$, 'permission denied');
RESET ROLE;
SET ROLE service_role;
SELECT ok('the server takes 15 waiting phone alerts', (SELECT count(*) FROM staff_case_push_claim(200)) = 15);
SELECT ok('and none the second time', (SELECT count(*) FROM staff_case_push_claim(200)) = 0);
RESET ROLE;
-- 3. Resolving a case clears its notices from every staff bell.
UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-1';
SELECT ok('shipping the order clears its notices for all staff', cleared(ex(1)));
SELECT ok('the other cases stay on the bell', open_notes(10) = 4 AND open_notes(11) = 4 AND open_notes(3) = 4);
SET ROLE authenticated; SELECT me(11,'yes');
SELECT ok('an administrator resolves a case with a note', staff_resolve_order_exception((SELECT id FROM order_staff_exceptions WHERE order_id='00000000-0000-4000-8000-000000000108'), 'Seller confirmed drop-off'));
RESET ROLE;
SELECT ok('a staff resolution clears its notices', cleared(ex(8)) AND open_notes(10) = 3);
UPDATE orders SET payment_status='refunded' WHERE order_number='TEST-7';
SELECT ok('a confirmed refund clears the refund notices', cleared(ex(7)) AND open_notes(10) = 2);
SELECT ok('cleared notices are kept as records', (SELECT count(*) FROM notifications) = 15 AND (SELECT count(*) FROM staff_case_notices) = 15);
-- 4. A case that reopens after a new deadline alerts again, once.
UPDATE orders SET shipping_due_at = now() + interval '1 day' WHERE order_number='TEST-13';
SELECT ok('a later ship-by time clears the notice', cleared(ex(13)));
UPDATE orders SET shipping_due_at = now() - interval '5 minutes' WHERE order_number='TEST-13';
SET ROLE service_role; SELECT ok('the missed new deadline opens one new case', (order_exceptions_sweep()->>'opened')::int = 1); RESET ROLE;
SELECT ok('with one new notice each', open_notes(10) = 2 AND (SELECT count(*) FROM notifications) = 18);
-- 5. A member's request for help on a cancellation.
SET ROLE authenticated; SELECT me(1);
INSERT INTO order_cancellations(order_id,requested_by,requested_by_role,reason) VALUES ('00000000-0000-4000-8000-000000000109','00000000-0000-4000-8000-000000000001','buyer','Seller is not answering');
RESET ROLE;
SELECT ok('an ordinary cancellation request between buyer and seller alerts no staff', (SELECT count(*) FROM notifications) = 18);
SET ROLE authenticated; UPDATE order_cancellations SET admin_requested=true, status='escalated' WHERE order_id='00000000-0000-4000-8000-000000000109'; RESET ROLE;
SELECT ok('asking PullBid Live to step in alerts owner and administrators once', open_notes(10) = 3 AND open_notes(11) = 3 AND open_notes(3) = 3 AND open_notes(1) = 0);
SELECT ok('the alert is tied to that request', (SELECT count(*) FROM staff_case_notices s JOIN order_cancellations c ON s.case_key = 'cancellation:'||c.id WHERE s.cleared_at IS NULL) = 3);
SET ROLE authenticated;
UPDATE order_cancellations SET messages = messages || jsonb_build_array(jsonb_build_object('user_id','00000000-0000-4000-8000-000000000001','username','buyer','role','buyer','body','Any update?','at',now())) WHERE order_id='00000000-0000-4000-8000-000000000109';
RESET ROLE;
SELECT ok('a later message repeats nothing and clears nothing', open_notes(10) = 3);
UPDATE order_cancellations SET status='accepted', resolved_at=now(), admin_id='00000000-0000-4000-8000-00000000000b' WHERE order_id='00000000-0000-4000-8000-000000000109';
SELECT ok('a staff decision clears the request from every bell', open_notes(10) = 2 AND open_notes(11) = 2 AND open_notes(3) = 2);
SET ROLE service_role; SELECT ok('a phone alert not yet sent for a resolved request is dropped', (SELECT count(*) FROM staff_case_push_claim(200) WHERE case_key LIKE 'cancellation:%') = 0); RESET ROLE;
-- 6. A member's request for help on a return.
INSERT INTO order_returns(id,order_id,buyer_id,seller_id,status) VALUES ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000105','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','requested');
SELECT ok('an ordinary return request alerts no staff', open_notes(10) = 2);
SET ROLE authenticated; SELECT me(1);
SELECT ok('the buyer asks PullBid Live to review the return', escalate_order_return('00000000-0000-4000-8000-000000000201'));
SELECT ok('asking twice is accepted', escalate_order_return('00000000-0000-4000-8000-000000000201'));
RESET ROLE;
SELECT ok('staff are alerted once', open_notes(10) = 3 AND open_notes(11) = 3 AND open_notes(1) = 0);
UPDATE order_returns SET status='approved' WHERE id='00000000-0000-4000-8000-000000000201';
SELECT ok('a return still in progress keeps its alert', open_notes(10) = 3);
UPDATE order_returns SET status='refunded' WHERE id='00000000-0000-4000-8000-000000000201';
SELECT ok('the finished return clears its alert', cleared('return:00000000-0000-4000-8000-000000000201') AND open_notes(10) = 2);
-- 7. A fault in this feature never stops a save.
BEGIN;
ALTER TABLE staff_case_notices RENAME TO staff_case_notices_broken;
UPDATE orders SET status='shipped', shipped_at=now() WHERE order_number='TEST-14';
SELECT ok('an order still ships when the alert records are unusable', (SELECT status='shipped' FROM orders WHERE order_number='TEST-14'));
UPDATE order_returns SET status='cancelled' WHERE id='00000000-0000-4000-8000-000000000201';
SELECT ok('a return still saves', (SELECT status='cancelled' FROM order_returns WHERE id='00000000-0000-4000-8000-000000000201'));
ROLLBACK;
