-- Isolated stubs mirroring the production objects 0078 touches (shapes from read-only metadata).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT COALESCE(nullif(current_setting('test.uid', true),''), (nullif(current_setting('request.jwt.claims', true),'')::json->>'sub'))::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.vault_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, name text, image_url text, category text,
  created_at timestamptz DEFAULT now(), estimated_value numeric, description text, price numeric, last_valued_at timestamptz,
  condition text, tcg_number text, tcg_set text, tcg_year text, back_image_url text, condition_prices jsonb, visibility text DEFAULT 'public',
  language text, is_demo boolean DEFAULT false, status text DEFAULT 'available', sold_at timestamptz, sold_stream_id uuid, market_price numeric,
  price_low numeric, price_high numeric, last_sold_price numeric, recent_sales_avg numeric, price_source text, price_source_url text,
  price_updated_at timestamptz, pricing_details jsonb, price_locked boolean, custom_price numeric, custom_price_source text, is_graded boolean,
  grader text, grade text, grading_cert text, graded_price numeric, card_identity_id text, image_source text, match_score int, confirmed_by text,
  price_tier text, price_range_low numeric, price_range_high numeric, listed_listing_id uuid, is_sold boolean DEFAULT false, grade_values jsonb,
  is_sealed boolean, price_confidence text, price_is_ai boolean, rarity text, variant text, enrichment_status text, ai_suggestion jsonb,
  ai_suggested_at timestamptz, original_image_url text, ai_image_url text, image_gallery jsonb, confidence_score numeric, needs_review boolean,
  review_reason text, identification_details jsonb, last_rescan_at timestamptz, wrong_match_reported_at timestamptz, match_history jsonb,
  incorrect_price_reported boolean, incorrect_price_reported_at timestamptz, purchase_price numeric, purchase_date date, purchased_from text,
  master_identity_id uuid, accept_trades boolean, trade_plus_cash boolean, accept_offers boolean, collection_only boolean, showcase_order smallint);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vault_cards TO authenticated;
ALTER TABLE public.vault_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users update own vault" ON public.vault_cards FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users read own vault" ON public.vault_cards FOR SELECT USING (auth.uid() = user_id);
-- 0077 production guard (verbatim).
CREATE FUNCTION public.security_vault_sale_state_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE editable constant text[] := ARRAY['showcase_order','visibility'];
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_sold,false) OR NEW.status = 'sold' OR NEW.sold_at IS NOT NULL OR NEW.sold_stream_id IS NOT NULL THEN
      RAISE EXCEPTION 'Sold status is set only by verified sale settlement' USING ERRCODE = '42501'; END IF;
    RETURN NEW; END IF;
  IF COALESCE(OLD.is_sold,false) OR OLD.status = 'sold' OR OLD.sold_at IS NOT NULL THEN
    IF (to_jsonb(NEW) - editable) IS DISTINCT FROM (to_jsonb(OLD) - editable) THEN RAISE EXCEPTION 'Sold cards are locked' USING ERRCODE = '42501'; END IF;
  ELSIF COALESCE(NEW.is_sold,false) OR NEW.status = 'sold' OR NEW.sold_at IS NOT NULL OR NEW.sold_stream_id IS DISTINCT FROM OLD.sold_stream_id THEN
    RAISE EXCEPTION 'Sold status is set only by verified sale settlement' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER a_security_vault_sale_state BEFORE INSERT OR UPDATE ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.security_vault_sale_state_guard();
-- Trusted settlement path (mirrors mark_vault_card_sold_on_queue_sold: definer).
CREATE FUNCTION public.settle_sale(_card uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  UPDATE public.vault_cards SET is_sold = true, status = 'sold', sold_at = now() WHERE id = _card $$;
GRANT EXECUTE ON FUNCTION public.settle_sale(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.settle_sale(uuid) FROM PUBLIC;

CREATE TABLE public.reward_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE, type text, title text, description text, credits int DEFAULT 0, xp int DEFAULT 0, badge_slug text, is_active boolean DEFAULT true);
CREATE TABLE public.reward_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, reward_def_id uuid, context_key text DEFAULT '', context_label text, status text, progress int, target int, unlocked_at timestamptz, claimed_at timestamptz, updated_at timestamptz, UNIQUE (user_id, reward_def_id, context_key));
CREATE TABLE public.credit_wallets (user_id uuid PRIMARY KEY, balance bigint DEFAULT 0, lifetime_earned bigint DEFAULT 0, lifetime_spent bigint DEFAULT 0, updated_at timestamptz);
CREATE TABLE public.credit_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount bigint, balance_after bigint, source text, ref_id text, description text);
CREATE TABLE public.user_rewards (user_id uuid, reward_slug text, quantity int DEFAULT 1, PRIMARY KEY (user_id, reward_slug));
CREATE TABLE public.xp_events (user_id uuid, amount int, reason text);
CREATE TABLE public.arena_companions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, xp int DEFAULT 0, level int DEFAULT 1);
CREATE TABLE public.user_achievements (user_id uuid, achievement_id uuid, UNIQUE (user_id, achievement_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reward_claims, public.user_rewards, public.arena_companions TO authenticated;
ALTER TABLE public.reward_claims ENABLE ROW LEVEL SECURITY; ALTER TABLE public.arena_companions ENABLE ROW LEVEL SECURITY; ALTER TABLE public.user_rewards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "reward claims self read" ON public.reward_claims FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Owners view own companions" ON public.arena_companions FOR SELECT USING (auth.uid() = user_id);

-- 0077 award_credits (verbatim shape: single-use trusted grant).
CREATE FUNCTION public.award_credits(_amount bigint, _source text DEFAULT 'reward_claim', _ref_id text DEFAULT NULL, _description text DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _new bigint; _grant text := current_setting('pullbid.trusted_credit_grant', true); BEGIN
  PERFORM set_config('pullbid.trusted_credit_grant', '', true);
  IF _grant IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Credits can only be granted by verified reward paths' USING ERRCODE='42501'; END IF;
  INSERT INTO public.credit_wallets(user_id,balance,lifetime_earned) VALUES (auth.uid(),_amount,_amount)
  ON CONFLICT (user_id) DO UPDATE SET balance=public.credit_wallets.balance+_amount RETURNING balance INTO _new;
  INSERT INTO public.credit_transactions(user_id,amount,balance_after,source,ref_id,description) VALUES (auth.uid(),_amount,_new,_source,_ref_id,_description);
  RETURN _new; END $$;
REVOKE EXECUTE ON FUNCTION public.award_credits(bigint,text,text,text) FROM PUBLIC;
CREATE FUNCTION public.award_xp(_amount integer, _reason text, _ref_id text DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ INSERT INTO public.xp_events VALUES (auth.uid(), _amount, _reason) $$;
CREATE FUNCTION public.grant_user_xp(_user_id uuid, _amount integer, _reason text, _ref_id text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ INSERT INTO public.xp_events VALUES (_user_id, _amount, _reason) $$;
-- Production pre-0078 claim_reward: grants any active reward without eligibility.
CREATE FUNCTION public.claim_reward(_def_slug text, _context_key text DEFAULT '', _context_label text DEFAULT NULL)
RETURNS TABLE(granted boolean, credits integer, xp integer, badge_slug text, title text, description text, new_balance bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _def public.reward_definitions%ROWTYPE; _bal bigint; BEGIN
  SELECT * INTO _def FROM public.reward_definitions WHERE slug=_def_slug AND is_active;
  INSERT INTO public.reward_claims(user_id,reward_def_id,context_key,status) VALUES (auth.uid(),_def.id,_context_key,'claimed') ON CONFLICT DO NOTHING;
  PERFORM set_config('pullbid.trusted_credit_grant','on',true); _bal := public.award_credits(_def.credits::bigint);
  RETURN QUERY SELECT true,_def.credits,_def.xp,_def.badge_slug,_def.title,_def.description,_bal; END $$;
GRANT EXECUTE ON FUNCTION public.claim_reward(text,text,text) TO authenticated;
CREATE FUNCTION public.claim_reward_for(_user_id uuid, _def_slug text, _context_key text DEFAULT '', _context_label text DEFAULT NULL)
RETURNS TABLE(granted boolean, credits integer, xp integer, badge_slug text, title text, description text, new_balance bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id)::text, true);
  RETURN QUERY SELECT * FROM public.claim_reward(_def_slug,_context_key,_context_label); END $$;
CREATE FUNCTION public.record_reward_progress(_def_slug text, _progress integer, _target integer, _context_key text DEFAULT '', _context_label text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _id uuid; _ready boolean := _target > 0 AND _progress >= _target; BEGIN
  SELECT id INTO _id FROM public.reward_definitions WHERE slug=_def_slug;
  INSERT INTO public.reward_claims(user_id,reward_def_id,context_key,status,progress,target) VALUES (auth.uid(),_id,COALESCE(_context_key,''),CASE WHEN _ready THEN 'ready_to_claim' ELSE 'in_progress' END,_progress,_target)
  ON CONFLICT (user_id,reward_def_id,context_key) DO UPDATE SET status = CASE WHEN public.reward_claims.status='claimed' THEN 'claimed' WHEN _ready THEN 'ready_to_claim' ELSE 'in_progress' END; END $$;
CREATE FUNCTION public.record_reward_progress_for(_user_id uuid, _def_slug text, _progress integer, _target integer, _context_key text DEFAULT '', _context_label text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id)::text, true);
  PERFORM public.record_reward_progress(_def_slug,_progress,_target,_context_key,_context_label); END $$;
CREATE FUNCTION public.unlock_achievement(_user_id uuid, _slug text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ INSERT INTO public.xp_events VALUES (_user_id, 50, 'achievement:'||_slug) $$;
GRANT EXECUTE ON FUNCTION public.unlock_achievement(uuid,text) TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
