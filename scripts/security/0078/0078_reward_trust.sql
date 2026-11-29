-- 0078: reward / arena-XP trust boundary and sold-card immutability (additive; no rows changed).
-- Preflight: objects this migration hardens must exist in the expected shape.
DO $pre$
BEGIN
  IF to_regprocedure('public.claim_reward(text,text,text)') IS NULL
     OR to_regprocedure('public.claim_reward_for(uuid,text,text,text)') IS NULL
     OR to_regprocedure('public.unlock_achievement(uuid,text)') IS NULL
     OR to_regprocedure('public.security_vault_sale_state_guard()') IS NULL THEN
    RAISE EXCEPTION '0078 preflight: required reward/vault functions are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.vault_cards'::regclass AND polname = 'Users update own vault') THEN
    RAISE EXCEPTION '0078 preflight: vault update policy not found';
  END IF;
END
$pre$;

-- 1. Sold-card state is not client-writable at the privilege layer (the 0077 trigger stays as a second guard).
REVOKE UPDATE ON public.vault_cards FROM PUBLIC, anon, authenticated;
GRANT UPDATE (
  name, image_url, category, estimated_value, description, price, last_valued_at, condition, tcg_number, tcg_set,
  tcg_year, back_image_url, condition_prices, visibility, language, market_price, price_low, price_high,
  last_sold_price, recent_sales_avg, price_source, price_source_url, price_updated_at, pricing_details, price_locked,
  custom_price, custom_price_source, is_graded, grader, grade, grading_cert, graded_price, card_identity_id,
  image_source, match_score, confirmed_by, price_tier, price_range_low, price_range_high, grade_values, is_sealed,
  price_confidence, price_is_ai, rarity, variant, enrichment_status, ai_suggestion, ai_suggested_at,
  original_image_url, ai_image_url, image_gallery, confidence_score, needs_review, review_reason,
  identification_details, last_rescan_at, wrong_match_reported_at, match_history, incorrect_price_reported,
  incorrect_price_reported_at, purchase_price, purchase_date, purchased_from, master_identity_id, accept_trades,
  trade_plus_cash, accept_offers, collection_only, showcase_order
) ON public.vault_cards TO authenticated;
ALTER POLICY "Users update own vault" ON public.vault_cards
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 2. Rewards: only a server-verified ready claim can be redeemed, exactly once, via the trusted wrapper.
CREATE OR REPLACE FUNCTION public.claim_reward(_def_slug text, _context_key text DEFAULT ''::text, _context_label text DEFAULT NULL::text)
RETURNS TABLE(granted boolean, credits integer, xp integer, badge_slug text, title text, description text, new_balance bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  _uid uuid := auth.uid();
  _def public.reward_definitions%ROWTYPE;
  _claim_id uuid;
  _bal bigint;
  _trusted text := current_setting('pullbid.trusted_reward_claim', true);
BEGIN
  PERFORM set_config('pullbid.trusted_reward_claim', '', true);
  IF _trusted IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Rewards can only be claimed through verified reward paths' USING ERRCODE = '42501';
  END IF;
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _def FROM public.reward_definitions WHERE slug = _def_slug AND is_active = true;
  IF _def.id IS NULL THEN RAISE EXCEPTION 'Reward not found or inactive'; END IF;

  -- Atomic single redemption: only a ready/unlocked row flips to claimed (row lock blocks concurrent replays).
  UPDATE public.reward_claims SET status = 'claimed', claimed_at = now(),
         unlocked_at = COALESCE(unlocked_at, now()),
         context_label = COALESCE(_context_label, context_label), updated_at = now()
   WHERE user_id = _uid AND reward_def_id = _def.id AND context_key = COALESCE(_context_key, '')
     AND status IN ('ready_to_claim', 'unlocked')
  RETURNING id INTO _claim_id;

  IF _claim_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.reward_claims WHERE user_id = _uid AND reward_def_id = _def.id
               AND context_key = COALESCE(_context_key, '') AND status = 'claimed') THEN
      SELECT balance INTO _bal FROM public.credit_wallets WHERE user_id = _uid;
      RETURN QUERY SELECT false, _def.credits, _def.xp, _def.badge_slug, _def.title, _def.description, COALESCE(_bal, 0);
      RETURN;
    END IF;
    RAISE EXCEPTION 'Reward has not been earned' USING ERRCODE = '42501';
  END IF;

  IF _def.credits > 0 THEN
    PERFORM set_config('pullbid.trusted_credit_grant', 'on', true);
    _bal := public.award_credits(_def.credits::bigint, 'reward_claim', _def.slug, _def.title);
  ELSE
    SELECT balance INTO _bal FROM public.credit_wallets WHERE user_id = _uid;
  END IF;
  IF _def.xp > 0 THEN
    PERFORM public.award_xp(_def.xp, 'reward', _def.slug);
  END IF;
  IF _def.badge_slug IS NOT NULL THEN
    INSERT INTO public.user_rewards (user_id, reward_slug) VALUES (_uid, _def.badge_slug)
    ON CONFLICT (user_id, reward_slug) DO NOTHING;
  END IF;
  RETURN QUERY SELECT true, _def.credits, _def.xp, _def.badge_slug, _def.title, _def.description, COALESCE(_bal, 0);
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.claim_reward(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_reward(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_reward_for(_user_id uuid, _def_slug text, _context_key text DEFAULT ''::text, _context_label text DEFAULT NULL::text)
RETURNS TABLE(granted boolean, credits integer, xp integer, badge_slug text, title text, description text, new_balance bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
  IF _user_id IS NULL THEN RAISE EXCEPTION 'user required'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('pullbid.trusted_reward_claim', 'on', true);
  RETURN QUERY SELECT * FROM public.claim_reward(_def_slug, _context_key, _context_label);
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.claim_reward_for(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_reward_for(uuid,text,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.record_reward_progress_for(uuid,text,integer,integer,text,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_reward_progress(text,integer,integer,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_reward_progress_for(uuid,text,integer,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_reward_progress(text,integer,integer,text,text) TO service_role;

-- 3. XP / achievements: no caller-chosen beneficiary or self-award entry points.
REVOKE EXECUTE ON FUNCTION public.unlock_achievement(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.award_xp(integer,text,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.grant_user_xp(uuid,integer,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_achievement(uuid,text), public.award_xp(integer,text,text), public.grant_user_xp(uuid,integer,text,text) TO service_role;
-- Companion XP, reward claims and badges have no browser write policies; drop the unused privileges too.
REVOKE INSERT, UPDATE ON public.arena_companions, public.reward_claims, public.user_rewards FROM PUBLIC, anon, authenticated;

-- Postflight.
DO $post$
BEGIN
  IF has_column_privilege('authenticated', 'public.vault_cards', 'is_sold', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.vault_cards', 'status', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.vault_cards', 'sold_at', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.vault_cards', 'sold_stream_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.vault_cards', 'user_id', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.vault_cards', 'visibility', 'UPDATE') THEN
    RAISE EXCEPTION '0078 postflight: vault column privileges are wrong';
  END IF;
  IF has_function_privilege('authenticated', 'public.claim_reward(text,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_reward_for(uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.unlock_achievement(uuid,text)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'public.arena_companions', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.reward_claims', 'INSERT') THEN
    RAISE EXCEPTION '0078 postflight: reward/XP privileges still open';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.vault_cards'::regclass AND tgname = 'a_security_vault_sale_state') THEN
    RAISE EXCEPTION '0078 postflight: sold-card trigger missing';
  END IF;
END
$post$;
