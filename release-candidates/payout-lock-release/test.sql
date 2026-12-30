\set l31 '''00000000-0000-4000-8000-000000000931'''
\set l32 '''00000000-0000-4000-8000-000000000932'''
\set l33 '''00000000-0000-4000-8000-000000000933'''
\set l34 '''00000000-0000-4000-8000-000000000934'''
\set l35 '''00000000-0000-4000-8000-000000000935'''
\set l36 '''00000000-0000-4000-8000-000000000936'''
\set l37 '''00000000-0000-4000-8000-000000000937'''
\set l99 '''00000000-0000-4000-8000-000000000999'''
SELECT ok('applying releases nothing by itself', (SELECT count(*) FROM payout_locks WHERE released_at IS NULL) = 7);
-- 1. Who may not release.
SET ROLE anon;
SELECT refused('a signed-out visitor cannot release a lock', format('SELECT staff_release_payout_lock(%L,%L)', :l31, 'refund settled'), 'permission denied');
RESET ROLE; SET ROLE authenticated;
SELECT me(2);
SELECT refused('the seller cannot release their own lock', format('SELECT staff_release_payout_lock(%L,%L)', :l31, 'refund settled'), 'Only an owner or administrator');
SELECT refused('the seller cannot change the lock directly', 'UPDATE payout_locks SET released_at = now()', 'permission denied');
SELECT refused('the internal money check is not callable by members', $q$SELECT payout_lock_holds_money('00000000-0000-4000-8000-000000000131')$q$, 'permission denied');
SELECT me(12,'yes');
SELECT refused('support staff cannot release a lock', format('SELECT staff_release_payout_lock(%L,%L)', :l31, 'refund settled'), 'Only an owner or administrator');
SELECT me(11);
SELECT refused('an administrator without the personal code cannot release', format('SELECT staff_release_payout_lock(%L,%L)', :l31, 'refund settled'), 'personal access code');
SELECT me(11,'yes');
SELECT refused('a reason is required', format('SELECT staff_release_payout_lock(%L,%L)', :l31, '  '), 'short reason');
-- 2. What may not be released.
SELECT refused('a lock on a paid, unrefunded order is never released here', format('SELECT staff_release_payout_lock(%L,%L)', :l32, 'looks old'), 'still holds money');
SELECT me(3,'yes');
SELECT refused('an administrator cannot release the lock on their own sale', format('SELECT staff_release_payout_lock(%L,%L)', :l33, 'refund settled'), 'bought or sold');
SELECT refused('an administrator cannot release a lock on an order they bought', format('SELECT staff_release_payout_lock(%L,%L)', :l34, 'refund settled'), 'bought or sold');
SELECT me(10,'yes');
SELECT refused('the owner is not excepted: the lock on the owner''s own sale needs another authorized person', format('SELECT staff_release_payout_lock(%L,%L)', :l37, 'refund settled'), 'bought or sold');
RESET ROLE;
SELECT ok('every refusal left every lock as it was', (SELECT count(*) FROM payout_locks WHERE released_at IS NULL) = 7 AND (SELECT count(*) FROM admin_action_log WHERE action = 'payout_lock_released') = 0);
-- 3. A settled lock is released once, with its record.
SET ROLE authenticated; SELECT me(11,'yes');
SELECT ok('an administrator releases a lock on a fully refunded order', staff_release_payout_lock(:l31, ' refund confirmed in May '));
SELECT ok('a second release of the same lock changes nothing', NOT staff_release_payout_lock(:l31, 'again please'));
SELECT ok('a lock released earlier is left alone', NOT staff_release_payout_lock(:l36, 'again please'));
SELECT ok('an unknown lock changes nothing', NOT staff_release_payout_lock('00000000-0000-4000-8000-000000000900', 'not there'));
SELECT ok('a lock on a charged-back order holds nothing and can be released', staff_release_payout_lock(:l35, 'chargeback recorded'));
SELECT me(10,'yes');
SELECT ok('the owner releases a lock whose order no longer exists', staff_release_payout_lock(:l99, 'order record gone'));
SELECT ok('the owner releases another member''s settled lock on an administrator''s sale', staff_release_payout_lock(:l33, 'refund settled'));
SELECT me(11,'yes');
SELECT ok('another administrator releases the settled lock on the owner''s sale', staff_release_payout_lock(:l37, 'refund settled, checked by a second person'));
SELECT ok('staff still read every lock, released ones included', (SELECT count(*) FROM payout_locks) = 8);
RESET ROLE;
SELECT ok('released locks are stamped; the others are untouched', NOT lockopen(31) AND NOT lockopen(35) AND NOT lockopen(99) AND NOT lockopen(33) AND NOT lockopen(37) AND lockopen(32) AND lockopen(34));
SELECT ok('amounts, reasons and notes are unchanged', (SELECT count(*) FROM payout_locks WHERE amount_cents = 3134 AND notes = 'refund issued') = 8);
SELECT ok('each release is recorded once with who, why and what', (SELECT count(*) FROM admin_action_log WHERE action = 'payout_lock_released') = 5
  AND (SELECT count(*) FROM admin_action_log WHERE action = 'payout_lock_released' AND target_id = :l31 AND admin_id = '00000000-0000-4000-8000-00000000000b' AND reason = 'refund confirmed in May'
       AND subject_user_id = '00000000-0000-4000-8000-000000000002' AND (after_state->>'amount_cents')::int = 3134 AND before_state->>'released_at' IS NULL) = 1);
SELECT ok('no order was changed', (SELECT count(*) FROM orders WHERE order_number IN ('TEST-31','TEST-32','TEST-33','TEST-34','TEST-35','TEST-36') AND amount = 10) = 6);
SELECT ok('nobody was notified', (SELECT count(*) FROM notifications) = :'n0');
