-- Cancelled and refunded orders. Runs after the simultaneous-payment rehearsal: automatic buying and paying are on,
-- the limits are $30 an order and $30 in 24 hours, one of orders 21/22 holds a $20 reservation, and orders 31, 32
-- and 40 are taken but not yet sent to the supplier.
\set OWNER '00000000-0000-0000-0000-00000000000a'
\set CJ '00000000-0000-0000-0000-000000000201'
CREATE FUNCTION public.refund(_n text, _state text) RETURNS text LANGUAGE sql AS $$
  INSERT INTO public.bazaar_order_refunds(order_id, amount_cents, reason, state, requested_by) VALUES (public.ord(_n), 100, 'Rehearsal refund', _state, '00000000-0000-0000-0000-00000000000b') RETURNING state $$;
CREATE FUNCTION public.race_reserved() RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT p.supplier_order_id FROM public.bazaar_supplier_payments p WHERE p.state = 'reserved' AND p.supplier_order_id IN (public.so('21'), public.so('22')) $$;

-- ---- Before the supplier order is placed ----
SELECT public.t('members cannot ask whether an order may be sent to a supplier', 'authenticated', :'OWNER', $$SELECT public.bazaar_auto_begin_place(public.so('31'))$$, 'ERROR: permission denied%');
SELECT public.t('the server cannot call the internal order check', 'service_role', NULL, $$SELECT public.bazaar_auto_order_open(public.ord('31'))::text$$, 'ERROR: permission denied%');
SELECT public.t('an open order that was taken may be sent to the supplier', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('31'))$$, 'ok');
SELECT public.c('(a refund is started for order 31 before it is sent)', $$SELECT public.refund('31', 'requested')$$, 'requested');
SELECT public.t('an order with a refund under way is never sent to the supplier', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('31'))$$, 'order_not_open');
SELECT public.t('asking again gives the same answer', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('31'))$$, 'order_not_open');
SELECT public.c('it is held and staff are told once', $$SELECT (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('31')) || '/' || (SELECT count(*) FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord('31'))::text$$, 'order_not_open/1');
UPDATE public.bazaar_orders SET status = 'canceled' WHERE id = public.ord('32');
SELECT public.t('a cancelled order is never sent to the supplier', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('32'))$$, 'order_not_open');

-- ---- After it is placed, before it is paid ----
SELECT public.t('(order 40 is sent and accepted)', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('40')) || public.bazaar_auto_placed(public.so('40'), 'CJ1040', 'SD1040')$$, 'okplaced');
SELECT public.t('an order already sent is not sent again', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('40'))$$, 'order_not_open');
SELECT public.c('(the customer of order 40 is refunded in full without cancelling the order)', $$SELECT public.refund('40', 'confirmed')$$, 'confirmed');
SELECT public.t('a refunded order is never paid for, although it is still approved for fulfillment', 'service_role', NULL, $$SELECT (SELECT status FROM public.bazaar_orders WHERE id = public.ord('40')) || '/' || public.bazaar_auto_reserve_payment(public.so('40'), 500, 'PAY40')$$, 'fulfillment_authorized/order_not_open');
SELECT public.c('it is held and has no payment', $$SELECT (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('40')) || '/' || (SELECT count(*) FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('40'))::text$$, 'order_not_open/0');

-- ---- A refund that failed does not stop the order; a refund after a payment was started does ----
SELECT public.rehearsal_order('41','live',ARRAY[:'CJ']::uuid[],500,800,2000);
SELECT public.rehearsal_order('42','live',ARRAY[:'CJ']::uuid[],500,800,2000);
SELECT public.t('(orders 41 and 42 are taken; 41 is sent and accepted)', 'service_role', NULL, $$SELECT public.bazaar_auto_claim(public.ord('41')) || public.bazaar_auto_claim(public.ord('42')) || public.bazaar_auto_begin_place(public.so('41')) || public.bazaar_auto_placed(public.so('41'), 'CJ1041', 'SD1041')$$, 'claimedclaimedokplaced');
SELECT public.c('(a refund for order 41 failed: the customer got nothing back)', $$SELECT public.refund('41', 'failed')$$, 'failed');
SELECT public.t('a failed refund does not stop the order', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('41'), 500, 'PAY41')$$, 'reserved');
SELECT public.c('(now a refund for order 41 is under way)', $$SELECT public.refund('41', 'requested')$$, 'requested');
SELECT public.t('a payment already started is not sent again once the customer is being refunded', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.so('41'), 500, 'PAY41')$$, 'order_not_open');
SELECT public.c('the started payment is kept as it is for a person to check, never given back blind', $$SELECT (SELECT state FROM public.bazaar_supplier_payments WHERE supplier_order_id = public.so('41')) || '/' || (SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('41'))$$, 'reserved/order_not_open');

-- ---- The pause also stops an order between being taken and being sent, and a payment already started ----
SELECT public.t('the Owner pauses', 'authenticated', :'OWNER', $$SELECT public.owner_pause_bazaar_fulfillment(true, 'Rehearsal: pause with work under way')::text$$, 'true');
SELECT public.t('while paused, an order already taken is not sent to the supplier', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('42'))$$, 'off');
SELECT public.t('while paused, a payment already started is not sent again', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.race_reserved(), 2000, 'RACE')$$, 'off');
SELECT public.c('pausing holds nothing and tells no one', $$SELECT coalesce((SELECT held_reason FROM public.bazaar_supplier_orders WHERE id = public.so('42')), 'not held') || '/' || (SELECT count(*) FROM public.bazaar_fulfillment_exceptions WHERE order_id = public.ord('42'))::text$$, 'not held/0');
SELECT public.t('the Owner resumes', 'authenticated', :'OWNER', $$SELECT public.owner_pause_bazaar_fulfillment(false, 'Rehearsal: resume after the pause')::text$$, 'false');
SELECT public.t('after resuming, the order may be sent', 'service_role', NULL, $$SELECT public.bazaar_auto_begin_place(public.so('42'))$$, 'ok');
SELECT public.t('after resuming, the started payment continues for the same amount only', 'service_role', NULL, $$SELECT public.bazaar_auto_reserve_payment(public.race_reserved(), 2000, 'RACE')$$, 'already_reserved');
