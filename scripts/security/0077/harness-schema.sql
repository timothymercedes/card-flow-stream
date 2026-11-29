-- Isolated stubs that mirror the production objects 0077 touches (shapes and reviewed call sites).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.suspended (user_id uuid);
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT auth.uid() IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.suspended WHERE user_id=auth.uid()) $$;
CREATE FUNCTION public.security_current_staff(_roles public.app_role[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.security_actor_active() AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role = ANY(_roles)) $$;
CREATE FUNCTION public.claim_break_slots(_stream_id uuid, _slot_numbers integer[]) RETURNS void LANGUAGE sql AS $$ SELECT $$;

CREATE TABLE public.vault_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, name text, status text DEFAULT 'available', is_sold boolean DEFAULT false, sold_at timestamptz, sold_stream_id uuid, showcase_order int, visibility text DEFAULT 'public', card_identity_id text);
CREATE TABLE public.credit_wallets (user_id uuid PRIMARY KEY, balance bigint DEFAULT 0, lifetime_earned bigint DEFAULT 0, lifetime_spent bigint DEFAULT 0, updated_at timestamptz DEFAULT now());
CREATE TABLE public.credit_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount bigint, balance_after bigint, source text, ref_id text, description text, created_at timestamptz DEFAULT now());
CREATE TABLE public.reward_claims (user_id uuid, ctx text, PRIMARY KEY (user_id, ctx));
CREATE TABLE public.stories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, image_url text, visibility text DEFAULT 'public', moderation_status text DEFAULT 'approved', moderation_reason text, moderation_category text, caption text);
CREATE TABLE public.live_streams (id uuid PRIMARY KEY, seller_id uuid);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, avatar_url text);
CREATE TABLE public.stream_moderators (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, host_id uuid, mod_user_id uuid, mod_username text, grant_source text, UNIQUE (stream_id, mod_user_id));
CREATE TABLE public.stream_collab_participants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, user_id uuid, username text, avatar_url text, UNIQUE (stream_id, user_id));
CREATE TABLE public.stream_collab_invites (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, host_id uuid, invitee_id uuid, invitee_username text, status text DEFAULT 'pending', responded_at timestamptz);
CREATE TABLE public.stream_collab_join_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, host_id uuid, requester_id uuid, requester_username text, requester_avatar_url text, status text DEFAULT 'pending', responded_at timestamptz);
CREATE TABLE public.break_slots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, buyer_id uuid, order_id uuid, slot_number int);
ALTER TABLE public.break_slots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyers claim break slot with paid order" ON public.break_slots FOR INSERT WITH CHECK (auth.uid() = buyer_id);
CREATE POLICY "Break reservations only through owner RPC" ON public.break_slots AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);

-- Mirrors production is_stream_staff (0074) for the collaboration path.
CREATE FUNCTION public.is_stream_staff(_stream_id uuid, _user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT _user=auth.uid() AND public.security_actor_active() AND EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=_stream_id AND (s.seller_id=_user OR EXISTS (
    SELECT 1 FROM public.stream_moderators m WHERE m.stream_id=s.id AND m.host_id=s.seller_id AND m.mod_user_id=_user AND (m.grant_source='manual' OR (
      m.grant_source IN ('collaboration','legacy_unverified') AND EXISTS (SELECT 1 FROM public.stream_collab_participants p WHERE p.stream_id=s.id AND p.user_id=_user)
      AND (EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id=s.id AND i.host_id=s.seller_id AND i.invitee_id=_user AND i.status='accepted')
        OR EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id=s.id AND j.host_id=s.seller_id AND j.requester_id=_user AND j.status='accepted')))))))
$$;

-- Production award_credits before 0077 (simplified ledger columns) and the two reviewed callers.
CREATE FUNCTION public.award_credits(_amount bigint, _source text DEFAULT 'reward_claim', _ref_id text DEFAULT NULL, _description text DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b bigint; BEGIN
  INSERT INTO public.credit_wallets(user_id,balance) VALUES (auth.uid(), _amount) ON CONFLICT (user_id) DO UPDATE SET balance=public.credit_wallets.balance+_amount RETURNING balance INTO b; RETURN b; END $$;
GRANT EXECUTE ON FUNCTION public.award_credits(bigint,text,text,text) TO authenticated;
CREATE FUNCTION public.claim_reward(_def_slug text, _context_key text DEFAULT '', _context_label text DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _bal bigint; _def record; BEGIN
  SELECT 500 AS credits, _def_slug AS slug, 'Reward' AS title INTO _def;
  INSERT INTO public.reward_claims VALUES (auth.uid(), 'r:'||_def_slug);
  _bal := public.award_credits(_def.credits::bigint, 'reward_claim', _def.slug, _def.title);
  RETURN _bal; END $$;
CREATE FUNCTION public.spin_collection_wheel(_context_key text, _context_label text DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE bal bigint; chosen record; BEGIN
  SELECT 100 AS credits, 'Slot' AS label INTO chosen;
  INSERT INTO public.reward_claims VALUES (auth.uid(), 'w:'||_context_key);
  bal := public.award_credits(chosen.credits::bigint, 'wheel_spin', _context_key, chosen.label);
  RETURN bal; END $$;
GRANT EXECUTE ON FUNCTION public.claim_reward(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.spin_collection_wheel(text,text) TO PUBLIC;

CREATE FUNCTION public.collab_invite_apply_accept() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE FUNCTION public.collab_join_request_apply_accept() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER collab_invite_apply_accept_trg BEFORE UPDATE ON public.stream_collab_invites FOR EACH ROW EXECUTE FUNCTION public.collab_invite_apply_accept();
CREATE TRIGGER collab_join_request_apply_accept_trg BEFORE UPDATE ON public.stream_collab_join_requests FOR EACH ROW EXECUTE FUNCTION public.collab_join_request_apply_accept();

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
-- 'Users update own vault' style ownership policy
ALTER TABLE public.vault_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.vault_cards FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY svc ON public.vault_cards FOR ALL TO service_role USING (true);
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.stories FOR ALL USING (true) WITH CHECK (auth.uid() = user_id OR public.security_current_staff(ARRAY['owner','admin','moderator']::public.app_role[]));
