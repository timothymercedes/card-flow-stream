SET ROLE authenticated;
SELECT set_config('test.uid','00000000-0000-0000-0000-000000000001',false);
INSERT INTO listings(seller_id,channel,title) VALUES(auth.uid(),'pb_store','owner product');
SELECT set_config('test.uid','00000000-0000-0000-0000-000000000002',false);
INSERT INTO listings(seller_id,channel,title) VALUES(auth.uid(),'pb_store','admin product');
DO $$DECLARE n int; BEGIN
 FOR n IN 3..6 LOOP
   PERFORM set_config('test.uid','00000000-0000-0000-0000-00000000000'||n,false);
   PERFORM test_denied('INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),''pb_store'')');
   INSERT INTO listings(seller_id,channel,title) VALUES(auth.uid(),'marketplace','member listing');
   PERFORM test_denied('UPDATE listings SET channel=''pb_store'' WHERE seller_id=auth.uid()');
   PERFORM test_denied('SELECT test_definer_insert()');
 END LOOP;
END$$;
-- Other divisions stay unchanged.
INSERT INTO listings(seller_id,channel,title) VALUES(auth.uid(),'bazaar','existing channel permission');
UPDATE listings SET price=10 WHERE seller_id=auth.uid() AND channel='marketplace';
RESET ROLE;
UPDATE test_accounts SET suspended=true WHERE user_id='00000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT set_config('test.uid','00000000-0000-0000-0000-000000000001',false);
SELECT test_denied('INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),''pb_store'')');
SELECT test_denied('UPDATE listings SET price=99 WHERE seller_id=auth.uid() AND channel=''pb_store''');
RESET ROLE;
UPDATE test_accounts SET suspended=false, banned_until=now()+interval '1 day' WHERE user_id='00000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT test_denied('INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),''pb_store'')');
RESET ROLE;
UPDATE test_accounts SET banned_until=NULL, deleted_at=now() WHERE user_id='00000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT test_denied('INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),''pb_store'')');
RESET ROLE;
DELETE FROM user_roles WHERE user_id='00000000-0000-0000-0000-000000000002';
SET ROLE authenticated;
SELECT set_config('test.uid','00000000-0000-0000-0000-000000000002',false);
SELECT test_denied('INSERT INTO listings(seller_id,channel) VALUES(auth.uid(),''pb_store'')');
SELECT test_denied('UPDATE listings SET channel=''marketplace'' WHERE seller_id=auth.uid()');
RESET ROLE;
-- Trusted settlement may update prices/inventory without needing a posting identity.
SELECT set_config('test.uid','',false);
SET ROLE service_role;
UPDATE listings SET price=20 WHERE channel='pb_store';
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM listings WHERE channel='pb_store')<>2 THEN RAISE EXCEPTION 'Unexpected PB Store inserts'; END IF;
 IF (SELECT count(*) FROM listings WHERE channel='marketplace' AND price=10)<>1 THEN RAISE EXCEPTION 'Marketplace regression'; END IF;
 IF (SELECT count(*) FROM listings WHERE channel='pb_store' AND price=20)<>2 THEN RAISE EXCEPTION 'Service settlement regression'; END IF;
END$$;
SET ROLE anon;
SELECT test_denied('INSERT INTO listings(seller_id,channel) VALUES(NULL,''pb_store'')');
RESET ROLE;
SELECT 'PASS: owner/admin inserts; member/moderator/support/unprivileged denial; conversions; definer bypass; suspended/banned/deleted/revoked; anonymous denial; Marketplace and settlement preserved' AS result;