\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION t(_label text, _uid text, _sql text, _expect_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ok boolean := true;
BEGIN
  PERFORM set_config('test.uid', _uid, false);
  BEGIN EXECUTE _sql; EXCEPTION WHEN insufficient_privilege THEN ok := false; END;
  PERFORM set_config('test.uid', '', false);
  IF ok IS DISTINCT FROM _expect_ok THEN RAISE EXCEPTION 'FAIL %: allowed=% expected=%', _label, ok, _expect_ok; END IF;
  RAISE NOTICE 'ok %', _label;
END $$;
\set flex '''show_off'',''show_off'''
SELECT t('unverified member cannot start a Flex', '00000000-0000-4000-8000-000000000001',
  $$INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000001','show_off','show_off')$$, false);
SELECT t('pending member cannot start a Flex', '00000000-0000-4000-8000-000000000005',
  $$INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000005','show_off','show_off')$$, false);
SELECT t('approved seller without verification cannot start a Flex', '00000000-0000-4000-8000-000000000004',
  $$INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000004','show_off','show_off')$$, false);
SELECT t('live-verified member starts a Flex', '00000000-0000-4000-8000-000000000002',
  $$INSERT INTO live_streams(id,seller_id,mode,stream_type) VALUES ('aaaaaaaa-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','show_off','show_off')$$, true);
SELECT t('verification-approved member starts a Flex', '00000000-0000-4000-8000-000000000003',
  $$INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000003','show_off','show_off')$$, true);
SELECT t('approved seller still starts a sale show', '00000000-0000-4000-8000-000000000004',
  $$INSERT INTO live_streams(id,seller_id) VALUES ('aaaaaaaa-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000004')$$, true);
SELECT t('unapproved member still cannot start a sale show', '00000000-0000-4000-8000-000000000001',
  $$INSERT INTO live_streams(seller_id) VALUES ('00000000-0000-4000-8000-000000000001')$$, false);
SELECT t('seller cannot turn a sale show into a Flex without verification', '00000000-0000-4000-8000-000000000004',
  $$UPDATE live_streams SET mode='show_off', stream_type='show_off' WHERE id='aaaaaaaa-0000-4000-8000-000000000004'$$, false);
-- Verification is later removed: the open Flex can still be paused and ended, but not reopened.
UPDATE profiles SET live_verified=false WHERE id='00000000-0000-4000-8000-000000000002';
SELECT t('host can pause an open Flex after losing verification', '00000000-0000-4000-8000-000000000002',
  $$UPDATE live_streams SET status='paused' WHERE id='aaaaaaaa-0000-4000-8000-000000000002'$$, true);
SELECT t('host can end an open Flex after losing verification', '00000000-0000-4000-8000-000000000002',
  $$UPDATE live_streams SET status='ended' WHERE id='aaaaaaaa-0000-4000-8000-000000000002'$$, true);
SELECT t('ended Flex cannot be reopened without verification', '00000000-0000-4000-8000-000000000002',
  $$UPDATE live_streams SET status='live' WHERE id='aaaaaaaa-0000-4000-8000-000000000002'$$, false);
SELECT t('server jobs are unaffected', '',
  $$INSERT INTO live_streams(seller_id,mode,stream_type) VALUES ('00000000-0000-4000-8000-000000000001','show_off','show_off')$$, true);
