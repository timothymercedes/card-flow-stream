-- Stand-ins: the live acceptance step and the live publish/show checks' condition (read from the live database Dec 18 2026).
CREATE SCHEMA auth; CREATE SCHEMA t;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, is_seller boolean DEFAULT false, seller_status text, verification_status text, stripe_account_id text,
  seller_agreement_version text, seller_agreement_accepted_at timestamptz, seller_agreement_review_required boolean DEFAULT false);
CREATE TABLE public.legal_acceptances (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, document_type text NOT NULL, version text NOT NULL, user_agent text, ip_address text,
  accepted_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, document_type, version));
CREATE TABLE public.listings (id uuid PRIMARY KEY, seller_id uuid NOT NULL, channel text DEFAULT 'marketplace', title text, price numeric, image_url text, description text, quantity int DEFAULT 1,
  accepts_offers boolean DEFAULT true, is_auction boolean DEFAULT false, closed_at timestamptz, closed_winner_id uuid);
CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, listing_id uuid, stream_id uuid, status text, payment_status text);
CREATE TABLE public.listing_bids (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid, user_id uuid, amount numeric);
CREATE TABLE public.offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid, buyer_id uuid, seller_id uuid, amount numeric, status text DEFAULT 'pending');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, sender_id uuid, type text, body text, link text, created_at timestamptz DEFAULT now());
-- The live notice check's rules that matter here (read from the live database Dec 18 2026 03:58 UTC).
CREATE FUNCTION public.notifications_validate_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  NEW.sender_id := auth.uid();
  IF NEW.body IS NULL OR length(NEW.body) = 0 OR length(NEW.body) > 500 THEN RAISE EXCEPTION 'Notification body must be 1..500 chars'; END IF;
  IF NOT (NEW.type = ANY (ARRAY['system','seller_agreement_reaccept','support','sale','won','offer'])) THEN RAISE EXCEPTION 'Notification type % is not allowed', NEW.type; END IF;
  IF NEW.link IS NOT NULL AND (length(NEW.link) > 200 OR left(NEW.link, 1) <> '/') THEN RAISE EXCEPTION 'Notification link must be an internal path starting with /'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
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
CREATE FUNCTION t.l(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-a000-' || lpad(i::text, 12, '0'))::uuid $$;
CREATE FUNCTION t.refused(q text, expected text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
  EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN IF SQLERRM = expected THEN RETURN true; END IF; RAISE NOTICE 'unexpected refusal: %', SQLERRM; RETURN false; END $$;
-- Roles as the live database has them, so the read step's permissions can be checked.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
-- Listings: 1-3 of the 1.0 seller (fixed price, auction, offers), 4 of the 1.1 seller, 5 company retail posted by the 1.0 seller,
-- 6 an auction of the 1.0 seller already won by buyer 3, 7 of the 1.0 seller with an offer accepted before the pause.
INSERT INTO public.listings(id, seller_id, channel, title, price, image_url, description, quantity, is_auction, closed_at, closed_winner_id) VALUES
 (t.l(1), t.u(1), 'marketplace', 'Fixed price card', 20, 'https://x/1.jpg', 'Near mint', 3, false, NULL, NULL),
 (t.l(2), t.u(1), 'marketplace', 'Auction card', 5, 'https://x/2.jpg', 'Auction', 1, true, NULL, NULL),
 (t.l(3), t.u(1), 'marketplace', 'Offer card', 50, 'https://x/3.jpg', 'Offers welcome', 1, false, NULL, NULL),
 (t.l(4), t.u(4), 'marketplace', 'Other seller card', 9, 'https://x/4.jpg', 'Other', 1, false, NULL, NULL),
 (t.l(5), t.u(1), 'pb_store', 'Company retail box', 99, 'https://x/5.jpg', 'Retail', 5, false, NULL, NULL),
 (t.l(6), t.u(1), 'marketplace', 'Won auction', 12, 'https://x/6.jpg', 'Won', 1, true, now() - interval '1 hour', t.u(3)),
 (t.l(7), t.u(1), 'marketplace', 'Accepted offer card', 40, 'https://x/7.jpg', 'Accepted', 1, false, NULL, NULL);
INSERT INTO public.listing_bids(listing_id, user_id, amount) VALUES (t.l(2), t.u(3), 6);
INSERT INTO public.offers(id, listing_id, buyer_id, seller_id, amount, status) VALUES
 ('00000000-0000-4000-b000-000000000001', t.l(7), t.u(3), t.u(1), 35, 'accepted'),
 ('00000000-0000-4000-b000-000000000002', t.l(3), t.u(3), t.u(1), 30, 'pending');
INSERT INTO public.orders(id, seller_id, buyer_id, listing_id, status, payment_status) VALUES ('00000000-0000-4000-c000-000000000001', t.u(1), t.u(3), t.l(1), 'pending', 'awaiting_payment');
CREATE TABLE t.before AS SELECT md5(string_agg(l.id::text || l.title || l.price || l.image_url || l.description || l.quantity || coalesce(l.closed_at::text, ''), ',' ORDER BY l.id)) AS print FROM public.listings l;
