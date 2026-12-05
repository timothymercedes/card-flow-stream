\set ON_ERROR_STOP 1
\set alice '''00000000-0000-0000-0000-00000000000a'''
\set bob '''00000000-0000-0000-0000-00000000000b'''
CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO anon, authenticated, service_role;
-- Runs one statement as a role and member, and records whether the outcome matches.
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  PERFORM set_config('test.uid', coalesce(_uid,''), true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 90), got LIKE _expect);
END $$;
-- people: a=alice b=bob (members), 5=seller, 6=buyer, 7=other member, 9=admin
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-000000000009','admin');
INSERT INTO public.vault_cards VALUES ('00000000-0000-0000-0000-0000000000c1', :alice), ('00000000-0000-0000-0000-0000000000c2', :bob), ('00000000-0000-0000-0000-0000000000c3', :alice);

-- ===== graded certificates =====
SELECT public.t('member writes a certificate row directly', 'authenticated', :alice, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000a','psa','11111111') RETURNING 'inserted'$q$, 'ERROR: permission denied%');
SELECT public.t('server registers the certificate for Alice', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number,grade) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000a','psa','11111111','9') RETURNING 'inserted'$q$, 'inserted');
SELECT public.t('server registers the same certificate for Bob', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000b','psa','11111111') RETURNING 'inserted'$q$, 'ERROR: duplicate key%');
SELECT public.t('server tries to hand the certificate to Bob', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET user_id='00000000-0000-0000-0000-00000000000b', vault_card_id='00000000-0000-0000-0000-0000000000c2' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('server tries to change the certificate number', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET cert_number='22222222' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('database owner tries to hand the certificate to Bob', 'postgres', NULL, $q$WITH x AS (UPDATE public.graded_cards SET user_id='00000000-0000-0000-0000-00000000000b' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: A registered certificate cannot be reassigned');
SELECT public.t('server attaches a certificate to someone else''s card', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000a','psa','33333333') RETURNING 'inserted'$q$, 'ERROR: A certificate can only be attached to its owner''s own card');
SELECT public.t('Alice edits her certificate row directly', 'authenticated', :alice, $q$WITH x AS (UPDATE public.graded_cards SET grade='10' WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, 'ERROR: permission denied%');
SELECT public.t('server refreshes Alice''s grade and moves it to her other card', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET grade='10', vault_card_id='00000000-0000-0000-0000-0000000000c3' WHERE cert_number='11111111' AND user_id='00000000-0000-0000-0000-00000000000a' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
SELECT public.t('certificate still belongs to Alice', 'postgres', NULL, $q$SELECT user_id::text || ' grade ' || grade FROM public.graded_cards WHERE cert_number='11111111'$q$, '00000000-0000-0000-0000-00000000000a grade 10');
SELECT public.t('Alice still sees her certificate', 'authenticated', :alice, $q$SELECT count(*)::text FROM public.graded_cards$q$, '1');
SELECT public.t('Bob cannot see Alice''s certificate', 'authenticated', :bob, $q$SELECT count(*)::text FROM public.graded_cards$q$, '0');
SELECT public.t('signed-out visitor cannot read certificates', 'anon', NULL, $q$SELECT count(*)::text FROM public.graded_cards$q$, 'ERROR: permission denied%');
SELECT public.t('Bob cannot remove Alice''s certificate', 'authenticated', :bob, $q$WITH x AS (DELETE FROM public.graded_cards WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, '0');
SELECT public.t('Alice can still remove her own certificate', 'authenticated', :alice, $q$WITH x AS (DELETE FROM public.graded_cards WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
-- ===== authorized server and administrator work continues =====
SELECT public.t('server registers the released certificate for Bob', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000b','psa','11111111') RETURNING 'inserted'$q$, 'inserted');
SELECT public.t('server refreshes Bob''s grade', 'service_role', NULL, $q$WITH x AS (UPDATE public.graded_cards SET grade='10', verified_at=now() WHERE cert_number='11111111' AND user_id='00000000-0000-0000-0000-00000000000b' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
SELECT public.t('an administrator still sees every certificate', 'authenticated', '00000000-0000-0000-0000-000000000009', $q$SELECT count(*)::text FROM public.graded_cards$q$, '1');
SELECT public.t('an administrator still removes a wrongly registered certificate', 'authenticated', '00000000-0000-0000-0000-000000000009', $q$WITH x AS (DELETE FROM public.graded_cards WHERE cert_number='11111111' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
SELECT public.t('server registers a certificate on Alice''s other card', 'service_role', NULL, $q$INSERT INTO public.graded_cards(vault_card_id,user_id,grader,cert_number) VALUES ('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-00000000000a','psa','33333333') RETURNING 'inserted'$q$, 'inserted');
SELECT public.t('removing that Vault card still removes its certificate', 'postgres', NULL, $q$WITH x AS (DELETE FROM public.vault_cards WHERE id='00000000-0000-0000-0000-0000000000c3' RETURNING 1) SELECT (SELECT count(*) FROM x) || '/' || (SELECT count(*) FROM public.graded_cards WHERE cert_number='33333333')$q$, '1/1');
SELECT public.t('the certificate is gone with its card', 'postgres', NULL, $q$SELECT count(*)::text FROM public.graded_cards WHERE cert_number='33333333'$q$, '0');
