\set ON_ERROR_STOP on
-- c(label, who, role, statement, before, after): 'ok' = must succeed; '=x' = the statement's answer must be x;
-- anything else = the exact refusal expected. Every check is undone afterwards, so checks never depend on each other.
CREATE OR REPLACE FUNCTION pg_temp.c(_label text, _uid text, _role text, _sql text, _before text, _after text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE want text := CASE current_setting('test.phase') WHEN 'before' THEN _before ELSE _after END; got text; ans text;
BEGIN
  PERFORM set_config('test.uid', CASE WHEN _uid = '' THEN '' ELSE '00000000-0000-4000-8000-0000000000' || _uid END, false);
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', _role);
    IF want LIKE '=%' THEN EXECUTE _sql INTO ans; got := '=' || coalesce(ans, 'null'); ELSE EXECUTE _sql; got := 'ok'; END IF;
    RAISE EXCEPTION 'undo' USING ERRCODE = 'ZZ001';
  EXCEPTION WHEN SQLSTATE 'ZZ001' THEN NULL; WHEN OTHERS THEN got := SQLERRM;
  END;
  RESET ROLE; PERFORM set_config('test.uid', '', false);
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL [%] %: got "%" wanted "%"', current_setting('test.phase'), _label, got, want; END IF;
  RAISE NOTICE 'ok %', _label;
END $$;
\set U '''00000000-0000-4000-8000-0000000000'
\set selfrev 'You cannot open or change a review of your own account'
-- 1. Username locks
SELECT pg_temp.c('administrator cannot open a review of their own account','0e','authenticated',
  $$INSERT INTO account_investigations(user_id,reason) VALUES ('00000000-0000-4000-8000-00000000000e','x')$$,'ok',:'selfrev');
SELECT pg_temp.c('administrator cannot lift the lock on their own review','0a','authenticated',
  $$UPDATE account_investigations SET override_at=now(), override_by='00000000-0000-4000-8000-00000000000a', override_reason='x' WHERE id='11111111-0000-4000-8000-00000000000a'$$,'ok',:'selfrev');
SELECT pg_temp.c('administrator cannot point another review at themselves to lift it','0a','authenticated',
  $$WITH u AS (UPDATE account_investigations SET user_id='00000000-0000-4000-8000-00000000000e' WHERE id='11111111-0000-4000-8000-00000000000a' RETURNING 1) SELECT count(*)::text FROM u$$,'=1',:'selfrev');
SELECT pg_temp.c('administrator under review cannot rename themselves','0a','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-00000000000a'$$,'ok','Name changes are locked for this account (under_review).');
SELECT pg_temp.c('administrator without a review renames themselves','0e','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-00000000000e'$$,'ok','ok');
SELECT pg_temp.c('administrator opens a review of another member','0e','authenticated',
  $$INSERT INTO account_investigations(user_id,reason) VALUES ('00000000-0000-4000-8000-000000000001','x')$$,'ok','ok');
SELECT pg_temp.c('a review records who really opened it','0e','authenticated',
  $$WITH i AS (INSERT INTO account_investigations(user_id,reason,opened_by) VALUES ('00000000-0000-4000-8000-000000000001','x','00000000-0000-4000-8000-00000000000b') RETURNING opened_by) SELECT right(opened_by::text,2) FROM i$$,'=0b','=0e');
SELECT pg_temp.c('an override records who really lifted the lock','0e','authenticated',
  $$WITH u AS (UPDATE account_investigations SET override_at=now(), override_by='00000000-0000-4000-8000-00000000000b', override_reason='x' WHERE id='11111111-0000-4000-8000-000000000007' RETURNING override_by) SELECT right(override_by::text,2) FROM u$$,'=0b','=0e');
SELECT pg_temp.c('administrator closes another member''s review','0e','authenticated',
  $$UPDATE account_investigations SET status='closed', closing_notes='n' WHERE id='11111111-0000-4000-8000-000000000007'$$,'ok','ok');
SELECT pg_temp.c('administrator renames another member under review','0e','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-000000000007'$$,'ok','ok');
SELECT pg_temp.c('Owner renames themselves','0b','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-00000000000b'$$,'ok','ok');
SELECT pg_temp.c('member renames themselves','01','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-000000000001'$$,'ok','ok');
SELECT pg_temp.c('member under review still cannot rename themselves','07','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-000000000007'$$,'Name changes are locked for this account (under_review).','Name changes are locked for this account (under_review).');
SELECT pg_temp.c('suspended member cannot rename themselves','02','authenticated',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-000000000002'$$,'ok','Name changes are locked for this account (suspended).');
SELECT pg_temp.c('suspended member still edits nothing else through this rule','02','authenticated',
  $$UPDATE profiles SET username=username WHERE id='00000000-0000-4000-8000-000000000002'$$,'ok','ok');
SELECT pg_temp.c('server jobs still rename and open reviews','','postgres',
  $$UPDATE profiles SET username='renamed' WHERE id='00000000-0000-4000-8000-000000000002'; INSERT INTO account_investigations(user_id,reason) VALUES ('00000000-0000-4000-8000-00000000000a','x')$$,'ok','ok');
-- 2. Bazaar prices
\set price 'Only the store owner or a store administrator can set prices'
SELECT pg_temp.c('catalog staff cannot lower a price','04','authenticated',
  $$UPDATE bazaar_product_variants SET price_cents=1 WHERE id='22222222-0000-4000-8000-0000000000bb'$$,'ok',:'price');
SELECT pg_temp.c('catalog staff cannot change the compare-at price','04','authenticated',
  $$UPDATE bazaar_product_variants SET compare_at_cents=5000 WHERE id='22222222-0000-4000-8000-0000000000bb'$$,'ok',:'price');
SELECT pg_temp.c('catalog staff cannot add a cheap new option','04','authenticated',
  $$INSERT INTO bazaar_product_variants(product_id,price_cents,quantity) VALUES ('22222222-0000-4000-8000-0000000000aa',1,9)$$,'ok',:'price');
SELECT pg_temp.c('catalog staff still saves stock and details with the price unchanged','04','authenticated',
  $$WITH u AS (UPDATE bazaar_product_variants SET quantity=7, sku='A1', price_cents=1000, compare_at_cents=NULL WHERE id='22222222-0000-4000-8000-0000000000bb' RETURNING quantity) SELECT quantity::text FROM u$$,'=7','=7');
SELECT pg_temp.c('store administrator changes a price','08','authenticated',
  $$WITH u AS (UPDATE bazaar_product_variants SET price_cents=900 WHERE id='22222222-0000-4000-8000-0000000000bb' RETURNING price_cents) SELECT price_cents::text FROM u$$,'=900','=900');
SELECT pg_temp.c('store owner adds a priced option','05','authenticated',
  $$INSERT INTO bazaar_product_variants(product_id,price_cents,quantity) VALUES ('22222222-0000-4000-8000-0000000000aa',1500,2)$$,'ok','ok');
SELECT pg_temp.c('platform administrator changes a price','0e','authenticated',
  $$WITH u AS (UPDATE bazaar_product_variants SET price_cents=950 WHERE id='22222222-0000-4000-8000-0000000000bb' RETURNING price_cents) SELECT price_cents::text FROM u$$,'=950','=950');
SELECT pg_temp.c('a member outside the store changes nothing','01','authenticated',
  $$WITH u AS (UPDATE bazaar_product_variants SET price_cents=1 WHERE id='22222222-0000-4000-8000-0000000000bb' RETURNING 1) SELECT count(*)::text FROM u$$,'=0','=0');
SELECT pg_temp.c('supplier sync (server) still reprices','','service_role',
  $$UPDATE bazaar_product_variants SET price_cents=1234 WHERE id='22222222-0000-4000-8000-0000000000bb'$$,'ok','ok');
-- 3. Auction queue
\set own 'Queue items can only be placed in your own show'
SELECT pg_temp.c('member cannot move their item into another seller''s show','01','authenticated',
  $$UPDATE auction_queue SET stream_id='33333333-0000-4000-8000-000000000001' WHERE id='55555555-0000-4000-8000-000000000002'$$,'ok',:'own');
SELECT pg_temp.c('member cannot add an item to another seller''s show','01','authenticated',
  $$INSERT INTO auction_queue(host_id,stream_id,title) VALUES ('00000000-0000-4000-8000-000000000001','33333333-0000-4000-8000-000000000001','x')$$,'ok',:'own');
SELECT pg_temp.c('member cannot attach an item to another seller''s scheduled show','01','authenticated',
  $$UPDATE auction_queue SET scheduled_show_id='44444444-0000-4000-8000-000000000003' WHERE id='55555555-0000-4000-8000-000000000002'$$,'ok',:'own');
SELECT pg_temp.c('host adds an item to their own show and scheduled show','03','authenticated',
  $$INSERT INTO auction_queue(host_id,stream_id,scheduled_show_id,title) VALUES ('00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000005','44444444-0000-4000-8000-000000000003','x')$$,'ok','ok');
SELECT pg_temp.c('host reorders, edits and removes their own items','03','authenticated',
  $$UPDATE auction_queue SET position=4, title='t' WHERE id='55555555-0000-4000-8000-000000000001'; DELETE FROM auction_queue WHERE id='55555555-0000-4000-8000-000000000004'$$,'ok','ok');
SELECT pg_temp.c('host moves an item between their own shows','03','authenticated',
  $$UPDATE auction_queue SET stream_id='33333333-0000-4000-8000-000000000005' WHERE id='55555555-0000-4000-8000-000000000001'$$,'ok','ok');
SELECT pg_temp.c('server settlement is unaffected','','service_role',
  $$UPDATE auction_queue SET stream_id='33333333-0000-4000-8000-000000000001' WHERE id='55555555-0000-4000-8000-000000000002'$$,'ok','ok');
SELECT pg_temp.c('viewer sees the queue of a public live show','06','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000001'$$,'=1','=1');
SELECT pg_temp.c('viewer sees the upcoming items of a public scheduled show','06','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000005'$$,'=1','=1');
SELECT pg_temp.c('viewer cannot read a private show''s items','06','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000003'$$,'=1','=0');
SELECT pg_temp.c('viewer cannot read an ended show''s items','06','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000004'$$,'=2','=0');
SELECT pg_temp.c('winner still reads the item they won after the show ended','01','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000004'$$,'=2','=1');
SELECT pg_temp.c('a member with an open offer still reads that item after the show ended','07','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE stream_id='33333333-0000-4000-8000-000000000004'$$,'=2','=1');
SELECT pg_temp.c('host still reads all of their own items','03','authenticated',
  $$SELECT count(*)::text FROM auction_queue WHERE host_id='00000000-0000-4000-8000-000000000003'$$,'=5','=5');
SELECT pg_temp.c('signed-out visitors read nothing from the table','','anon',
  $$SELECT count(*)::text FROM auction_queue$$,'=0','=0');
-- 4. Arena badges
SELECT pg_temp.c('member cannot read another member''s badges','06','authenticated',
  $$SELECT count(*)::text FROM arena_badges WHERE user_id='00000000-0000-4000-8000-000000000001'$$,'=1','=0');
SELECT pg_temp.c('signed-out visitors cannot read badges','','anon', $$SELECT count(*)::text FROM arena_badges$$,'=2','=0');
SELECT pg_temp.c('member reads their own badges','01','authenticated', $$SELECT count(*)::text FROM arena_badges$$,'=2','=1');
-- 5. Account holds
SELECT pg_temp.c('moderator cannot read account holds','0c','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=1','=0');
SELECT pg_temp.c('support cannot read account holds','0d','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=1','=0');
SELECT pg_temp.c('administrator reads account holds','0e','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=1','=1');
SELECT pg_temp.c('Owner reads account holds','0b','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=1','=1');
SELECT pg_temp.c('member reads their own hold','01','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=1','=1');
SELECT pg_temp.c('another member reads no hold','06','authenticated', $$SELECT count(*)::text FROM account_holds$$,'=0','=0');
-- 6. Buyer restrictions and review queue
SELECT pg_temp.c('a new restriction records who really issued it','0e','authenticated',
  $$WITH i AS (INSERT INTO buyer_restrictions(user_id,kind,reason,created_by,created_at) VALUES ('00000000-0000-4000-8000-000000000006','limit','r','00000000-0000-4000-8000-00000000000b','2020-01-01') RETURNING created_by, created_at) SELECT right(created_by::text,2) || (created_at > now() - interval '1 minute') FROM i$$,'=0bfalse','=0etrue');
SELECT pg_temp.c('the issuer of an existing restriction cannot be rewritten','0e','authenticated',
  $$WITH u AS (UPDATE buyer_restrictions SET created_by='00000000-0000-4000-8000-00000000000c', reason='edited' WHERE id='66666666-0000-4000-8000-000000000001' RETURNING created_by, reason) SELECT right(created_by::text,2) || reason FROM u$$,'=0cedited','=0bedited');
SELECT pg_temp.c('clearing a restriction records who really cleared it','0e','authenticated',
  $$WITH u AS (UPDATE buyer_restrictions SET active=false, cleared_at=now(), cleared_by='00000000-0000-4000-8000-00000000000b' WHERE id='66666666-0000-4000-8000-000000000001' RETURNING cleared_by, active) SELECT right(cleared_by::text,2) || active FROM u$$,'=0bfalse','=0efalse');
SELECT pg_temp.c('a restriction cannot be moved to another member','0e','authenticated',
  $$WITH u AS (UPDATE buyer_restrictions SET user_id='00000000-0000-4000-8000-000000000006' WHERE id='66666666-0000-4000-8000-000000000001' RETURNING user_id) SELECT right(user_id::text,2) FROM u$$,'=06','=01');
SELECT pg_temp.c('reviewed restriction steps (server) keep their own record','','service_role',
  $$WITH i AS (INSERT INTO buyer_restrictions(user_id,kind,reason,created_by) VALUES ('00000000-0000-4000-8000-000000000006','limit','r','00000000-0000-4000-8000-00000000000b') RETURNING created_by) SELECT right(created_by::text,2) FROM i$$,'=0b','=0b');
SELECT pg_temp.c('moderator cannot point a buyer review at another member','0c','authenticated',
  $$WITH u AS (UPDATE buyer_review_queue SET buyer_id='00000000-0000-4000-8000-000000000006' WHERE id='77777777-0000-4000-8000-000000000001' RETURNING buyer_id) SELECT right(buyer_id::text,2) FROM u$$,'=06','=01');
SELECT pg_temp.c('moderator resolves a review and is recorded as the resolver','0c','authenticated',
  $$WITH u AS (UPDATE buyer_review_queue SET status='dismissed', resolution_notes='n', resolved_at=now(), resolved_by='00000000-0000-4000-8000-00000000000b' WHERE id='77777777-0000-4000-8000-000000000001' RETURNING status, resolved_by, resolution_notes) SELECT status || right(resolved_by::text,2) || resolution_notes FROM u$$,'=dismissed0bn','=dismissed0cn');
-- 7. Evidence
SELECT pg_temp.c('member cannot backdate uploaded evidence','01','authenticated',
  $$WITH i AS (INSERT INTO moderation_evidence(uploaded_by,file_url,created_at) VALUES ('00000000-0000-4000-8000-000000000001','f','2020-01-01') RETURNING created_at) SELECT (created_at > now() - interval '1 minute')::text FROM i$$,'=false','=true');
SELECT pg_temp.c('member uploads evidence normally','01','authenticated',
  $$INSERT INTO moderation_evidence(uploaded_by,file_url) VALUES ('00000000-0000-4000-8000-000000000001','f')$$,'ok','ok');
-- 8. Live chat
SELECT pg_temp.c('member cannot backdate a chat message','06','authenticated',
  $$WITH i AS (INSERT INTO chat_messages(stream_id,user_id,content,created_at) VALUES ('33333333-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','hi','2020-01-01') RETURNING created_at) SELECT (created_at > now() - interval '1 minute')::text FROM i$$,'=false','=true');
SELECT pg_temp.c('backdating no longer skips the 30-a-minute limit','06','authenticated',
  $$INSERT INTO chat_messages(stream_id,user_id,content,created_at) SELECT '33333333-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','m' || g,'2020-01-01' FROM generate_series(1,31) g$$,'ok','Slow down — chat rate limit reached');
SELECT pg_temp.c('backdating no longer skips slow mode','06','authenticated',
  $$INSERT INTO chat_messages(stream_id,user_id,content,created_at) SELECT '33333333-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000006','m' || g,'2020-01-01' FROM generate_series(1,2) g$$,'ok','Slow mode: wait a moment before chatting again');
SELECT pg_temp.c('thirty messages in a minute are still allowed','06','authenticated',
  $$INSERT INTO chat_messages(stream_id,user_id,content) SELECT '33333333-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','m' || g FROM generate_series(1,30) g$$,'ok','ok');
SELECT pg_temp.c('a normal message is posted under the member''s own name','06','authenticated',
  $$WITH i AS (INSERT INTO chat_messages(stream_id,user_id,content,username) VALUES ('33333333-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','hi','someone else') RETURNING username) SELECT username FROM i$$,'=user06','=user06');
-- 9. Daily login reward
SELECT pg_temp.c('first claim of the day pays, a second does not','01','authenticated',
  $$SELECT (SELECT already_claimed FROM claim_daily_login())::text || (SELECT already_claimed FROM claim_daily_login())::text$$,'=falsetrue','=falsetrue');
