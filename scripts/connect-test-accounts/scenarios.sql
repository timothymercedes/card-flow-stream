\set ON_ERROR_STOP on
CREATE TEMP TABLE results (n serial, name text, ok boolean); GRANT ALL ON results TO PUBLIC; GRANT USAGE ON SEQUENCE results_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.refused(_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
CREATE FUNCTION pg_temp.touched(_sql text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN EXECUTE _sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;

-- Server (service role) saves test accounts for sellers A and B.
SET ROLE service_role;
INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000a', 'acct_TESTsellerA');
INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000b', 'acct_TESTsellerB');
INSERT INTO results (name, ok) SELECT 'new test account starts incomplete with nothing enabled',
  onboarding_status = 'incomplete' AND NOT charges_enabled AND NOT payouts_enabled AND NOT transfers_active FROM public.stripe_test_accounts WHERE stripe_account_id = 'acct_TESTsellerA';
INSERT INTO results (name, ok) VALUES
 ('a seller cannot get a second test account', pg_temp.refused($$INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000a', 'acct_TESTsecond')$$)),
 ('one Stripe account cannot belong to two sellers', pg_temp.refused($$INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000c', 'acct_TESTsellerA')$$)),
 ('a live payout account id is refused as a test account', pg_temp.refused($$INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000c', 'acct_LIVEseller1')$$)),
 ('a malformed account id is refused', pg_temp.refused($$INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000c', 'not-an-account')$$)),
 ('complete is refused while transfers are not active', pg_temp.refused($$UPDATE public.stripe_test_accounts SET onboarding_status='complete', charges_enabled=true, payouts_enabled=true, details_submitted=true WHERE stripe_account_id='acct_TESTsellerA'$$)),
 ('an unknown status is refused', pg_temp.refused($$UPDATE public.stripe_test_accounts SET onboarding_status='verified' WHERE stripe_account_id='acct_TESTsellerA'$$)),
 ('a test account cannot be moved to another seller', pg_temp.refused($$UPDATE public.stripe_test_accounts SET seller_id='00000000-0000-4000-8000-00000000000c' WHERE stripe_account_id='acct_TESTsellerA'$$)),
 ('a test account id cannot be swapped', pg_temp.refused($$UPDATE public.stripe_test_accounts SET stripe_account_id='acct_TESTother' WHERE stripe_account_id='acct_TESTsellerA'$$));
UPDATE public.stripe_test_accounts SET onboarding_status='pending', details_submitted=true WHERE stripe_account_id='acct_TESTsellerA';
UPDATE public.stripe_test_accounts SET onboarding_status='complete', charges_enabled=true, payouts_enabled=true, details_submitted=true, transfers_active=true WHERE stripe_account_id='acct_TESTsellerA';
INSERT INTO results (name, ok) SELECT 'server sync can move a seller to complete once everything is enabled', onboarding_status='complete' FROM public.stripe_test_accounts WHERE stripe_account_id='acct_TESTsellerA';
UPDATE public.stripe_test_accounts SET onboarding_status='restricted', payouts_enabled=false WHERE stripe_account_id='acct_TESTsellerA';
INSERT INTO results (name, ok) SELECT 'server sync can move a seller back to restricted', onboarding_status='restricted' FROM public.stripe_test_accounts WHERE stripe_account_id='acct_TESTsellerA';
RESET ROLE;

-- Seller A signed in.
SET test.uid = '00000000-0000-4000-8000-00000000000a'; SET ROLE authenticated;
INSERT INTO results (name, ok) SELECT 'seller A reads only their own test account', count(*) = 1 AND bool_and(seller_id = '00000000-0000-4000-8000-00000000000a') FROM public.stripe_test_accounts;
INSERT INTO results (name, ok) SELECT 'seller A cannot read seller B''s test account', count(*) = 0 FROM public.stripe_test_accounts WHERE stripe_account_id = 'acct_TESTsellerB';
INSERT INTO results (name, ok) VALUES
 ('a signed-in seller cannot create a test account from the browser', pg_temp.refused($$INSERT INTO public.stripe_test_accounts (seller_id, stripe_account_id) VALUES ('00000000-0000-4000-8000-00000000000a', 'acct_TESTforged')$$)),
 ('a signed-in seller cannot mark themselves complete', pg_temp.refused($$UPDATE public.stripe_test_accounts SET onboarding_status='complete', charges_enabled=true, payouts_enabled=true, details_submitted=true, transfers_active=true$$)),
 ('a signed-in seller cannot delete a test account', pg_temp.refused($$DELETE FROM public.stripe_test_accounts WHERE true$$));
RESET ROLE;
-- Signed out.
SET test.uid = ''; SET ROLE anon;
INSERT INTO results (name, ok) VALUES ('signed-out visitors cannot read test accounts', pg_temp.refused($$SELECT 1 FROM public.stripe_test_accounts$$));
RESET ROLE;

-- Live records are untouched by everything above.
INSERT INTO results (name, ok) SELECT 'live payout accounts are unchanged', count(*) = 1 AND bool_and(stripe_account_id='acct_LIVEseller1' AND charges_enabled AND payouts_enabled AND details_submitted) FROM public.stripe_accounts;
INSERT INTO results (name, ok) SELECT 'live seller profile statuses are unchanged', bool_and(stripe_onboarding_status = 'not_started') FROM public.profiles;
INSERT INTO results (name, ok) SELECT 'seller B''s account is unaffected by seller A''s changes', onboarding_status='incomplete' FROM public.stripe_test_accounts WHERE stripe_account_id='acct_TESTsellerB';
DELETE FROM public.profiles WHERE id = '00000000-0000-4000-8000-00000000000b';
INSERT INTO results (name, ok) SELECT 'deleting a seller removes their test account', count(*) = 0 FROM public.stripe_test_accounts WHERE stripe_account_id='acct_TESTsellerB';

SELECT n, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, name FROM results ORDER BY n;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed FROM results \gset
\echo :passed passed, :failed failed
SELECT CASE WHEN :failed > 0 THEN 1/0 END;
