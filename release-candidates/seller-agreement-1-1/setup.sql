-- Stand-ins: the live acceptance step and the live publish/show checks' condition (read from the live database Dec 18 2026).
CREATE SCHEMA auth; CREATE SCHEMA t;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, is_seller boolean DEFAULT false, seller_status text, verification_status text, stripe_account_id text,
  seller_agreement_version text, seller_agreement_accepted_at timestamptz, seller_agreement_review_required boolean DEFAULT false);
CREATE TABLE public.legal_acceptances (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, document_type text NOT NULL, version text NOT NULL, user_agent text, ip_address text,
  accepted_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, document_type, version));
CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, body text, link text);
CREATE FUNCTION public.notify_user(_user_id uuid, _type text, _category text, _body text, _link text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF NOT (_type = ANY (ARRAY['system','seller_agreement_reaccept','support'])) OR length(_body) > 500 OR left(_link, 1) <> '/' THEN RAISE EXCEPTION 'notice refused'; END IF;
  INSERT INTO public.notifications(user_id, type, body, link) VALUES (_user_id, _type, _body, _link); END $$;
CREATE OR REPLACE FUNCTION public.accept_seller_agreement(_version text DEFAULT '1.0'::text, _user_agent text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _uid uuid := auth.uid(); _at timestamptz := now();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  INSERT INTO public.legal_acceptances (user_id, document_type, version, user_agent, accepted_at)
  VALUES (_uid, 'seller_agreement', _version, LEFT(_user_agent, 200), _at)
  ON CONFLICT (user_id, document_type, version) DO UPDATE SET accepted_at = COALESCE(public.legal_acceptances.accepted_at, EXCLUDED.accepted_at);
  UPDATE public.profiles SET seller_agreement_version = _version, seller_agreement_accepted_at = _at, seller_agreement_review_required = false WHERE id = _uid;
  RETURN jsonb_build_object('version', _version, 'accepted_at', _at);
END; $function$;
-- The condition both live checks use before a listing is published or a sale show starts.
CREATE FUNCTION t.may_sell(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u AND p.seller_agreement_accepted_at IS NOT NULL AND p.seller_agreement_review_required IS NOT TRUE) $$;
CREATE TABLE t.passed (n serial, what text);
CREATE FUNCTION t.u(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-9000-' || lpad(i::text, 12, '0'))::uuid $$;
CREATE FUNCTION t.ok(cond boolean, what text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF; INSERT INTO t.passed(what) VALUES (what); RAISE NOTICE 'ok  %', what; END $$;
-- 1: seller on 1.0. 2: seller never accepted. 3: buyer. 4: seller already on 1.1.
INSERT INTO public.profiles(id, is_seller, seller_status, verification_status, stripe_account_id, seller_agreement_version, seller_agreement_accepted_at) VALUES
 (t.u(1), true, 'approved', 'approved', 'acct_1', '1.0', now() - interval '30 days'), (t.u(2), true, 'approved', 'approved', 'acct_2', NULL, NULL),
 (t.u(3), false, NULL, NULL, NULL, NULL, NULL), (t.u(4), true, 'approved', 'approved', 'acct_4', '1.1', now());
INSERT INTO public.legal_acceptances(user_id, document_type, version, accepted_at) VALUES (t.u(1), 'seller_agreement', '1.0', now() - interval '30 days');
INSERT INTO public.orders(seller_id, status) VALUES (t.u(1), 'paid');
