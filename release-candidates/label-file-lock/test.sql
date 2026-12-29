\set o21 '''00000000-0000-4000-8000-000000000121'''
\set o22 '''00000000-0000-4000-8000-000000000122'''
\set o24 '''00000000-0000-4000-8000-000000000124'''
\set o25 '''00000000-0000-4000-8000-000000000125'''
\set o26 '''00000000-0000-4000-8000-000000000126'''
-- 1. Before the lock the label stays on the order; nothing moves on ordinary saves.
SELECT ok('applying moves nothing by itself', (SELECT count(*) FROM order_label_files) = 0);
SET ROLE authenticated; SELECT me(2);
UPDATE orders SET packed_at = now() WHERE order_number = 'TEST-21';
RESET ROLE;
SELECT ok('an unverified order keeps its label after a seller save', onorder(21) IS NOT NULL AND vault(21) IS NULL);
-- 2. The seller's own package scan locks the label in the same save.
SET ROLE authenticated; SELECT me(2);
UPDATE orders SET dropoff_scanned_at = now(), prep_status = 'ready_for_dropoff' WHERE order_number = 'TEST-22';
SELECT ok('after the package scan the seller''s browser reads no label address', (SELECT label_url IS NULL AND tracking_number IS NOT NULL AND label_purchased_at IS NOT NULL FROM orders WHERE order_number = 'TEST-22'));
SELECT refused('the seller cannot read the kept label files', 'SELECT * FROM order_label_files', 'permission denied');
SELECT refused('the seller cannot write the kept label files', $q$INSERT INTO order_label_files VALUES ('00000000-0000-4000-8000-000000000122','https://x.example/a.pdf')$q$, 'permission denied');
SELECT refused('the seller cannot create a reprint authorization', $q$INSERT INTO order_label_reprints(order_id,seller_id,authorized_by,reason,expires_at) VALUES ('00000000-0000-4000-8000-000000000122',auth.uid(),auth.uid(),'self',now()+interval '1 day')$q$, 'permission denied');
SELECT refused('the seller cannot authorize their own reprint', $q$SELECT staff_authorize_label_reprint('00000000-0000-4000-8000-000000000122','please')$q$, 'Only an owner or administrator');
SELECT me(1);
SELECT ok('the buyer reads no label address either', (SELECT label_url IS NULL FROM orders WHERE order_number = 'TEST-22'));
RESET ROLE;
SELECT ok('the address is kept for the server, unchanged', vault(22) = 'https://easypost-files.example/label-TEST-22.pdf');
-- 3. A carrier notice (server save) and a closed order lock it too.
SET ROLE service_role;
UPDATE orders SET status = 'shipped', shipped_at = now(), first_scan_at = now() WHERE order_number = 'TEST-23';
UPDATE orders SET status = 'cancelled' WHERE order_number = 'TEST-24';
UPDATE orders SET status = 'shipped', shipped_at = now() WHERE order_number = 'TEST-25';
RESET ROLE;
SELECT ok('carrier acceptance locks the label', onorder(23) IS NULL AND vault(23) IS NOT NULL);
SELECT ok('a closed order locks the label', onorder(24) IS NULL AND vault(24) IS NOT NULL);
SELECT ok('a later save on a locked order changes nothing', (SELECT count(*) FROM order_label_files) = 4);
SET ROLE service_role;
UPDATE orders SET label_url = 'https://easypost-files.example/new.pdf' WHERE order_number = 'TEST-23';
RESET ROLE;
SELECT ok('a label written to a locked order goes straight to the kept files', onorder(23) IS NULL AND vault(23) = 'https://easypost-files.example/new.pdf');
SELECT ok('the lock rule matches the server rule for an open order', NOT (SELECT order_label_locked(o) FROM orders o WHERE order_number = 'TEST-26'));
-- 4. The staff exception: owner or administrator, code entered, reason, never their own order, recorded, one at a time.
SET ROLE authenticated;
SELECT me(12,'yes');
SELECT refused('support staff cannot authorize a reprint', format('SELECT staff_authorize_label_reprint(%L,%L)', :o22, 'label smudged'), 'Only an owner or administrator');
SELECT me(11);
SELECT refused('an administrator without the personal code cannot authorize', format('SELECT staff_authorize_label_reprint(%L,%L)', :o22, 'label smudged'), 'personal access code');
SELECT me(11,'yes');
SELECT refused('a reason is required', format('SELECT staff_authorize_label_reprint(%L,%L)', :o22, ' '), 'short reason');
SELECT refused('a closed order cannot be reprinted', format('SELECT staff_authorize_label_reprint(%L,%L)', :o24, 'label smudged'), 'closed');
SELECT refused('an unlocked label needs no authorization', format('SELECT staff_authorize_label_reprint(%L,%L)', :o26, 'label smudged'), 'not locked');
SELECT me(3,'yes');
SELECT refused('an administrator cannot authorize a reprint on an order they sold', format('SELECT staff_authorize_label_reprint(%L,%L)', :o25, 'label smudged'), 'bought or sold');
SELECT me(11,'yes');
SELECT ok('an administrator authorizes a reprint for 30 minutes', (SELECT x BETWEEN now() + interval '29 minutes' AND now() + interval '31 minutes' FROM (SELECT staff_authorize_label_reprint(:o22, 'label smudged in the printer') AS x OFFSET 0) s));
SELECT refused('a second authorization while one is open is refused', format('SELECT staff_authorize_label_reprint(%L,%L)', :o22, 'again'), 'already authorized');
SELECT ok('staff read the authorization', (SELECT count(*) FROM order_label_reprints) = 1);
SELECT me(2);
SELECT ok('the seller sees their own authorization', (SELECT count(*) FROM order_label_reprints WHERE order_id = :o22 AND used_at IS NULL AND expires_at > now()) = 1);
SELECT ok('the authorization still exposes no label address to the seller', (SELECT label_url IS NULL FROM orders WHERE order_number = 'TEST-22'));
SELECT refused('the seller cannot extend or reuse an authorization', 'UPDATE order_label_reprints SET expires_at = now() + interval ''1 year''', 'permission denied');
SELECT me(1);
SELECT ok('another member sees no authorization', (SELECT count(*) FROM order_label_reprints) = 0);
RESET ROLE;
SELECT ok('the authorization is recorded with the staff member and reason', (SELECT count(*) FROM admin_action_log WHERE action = 'label_reprint_authorized' AND admin_id = '00000000-0000-4000-8000-00000000000b' AND reason = 'label smudged in the printer') = 1);
SELECT ok('the seller is told once; the buyer is not told', notices(2) = 1 AND notices(1) = 0);
-- 5. The server marks it used after handing over the file; then it is closed.
SET ROLE service_role;
UPDATE order_label_reprints SET used_at = now() WHERE order_id = :o22 AND used_at IS NULL;
RESET ROLE;
SET ROLE authenticated; SELECT me(2);
SELECT ok('a used authorization is no longer open', (SELECT count(*) FROM order_label_reprints WHERE order_id = :o22 AND used_at IS NULL AND expires_at > now()) = 0);
RESET ROLE;
