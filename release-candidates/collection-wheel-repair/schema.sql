-- Collection Reward Wheel repair: one clause changed, nothing else. The result column "reward_slug" clashed with the
-- inventory column, so a spin that landed on a title, frame, badge, trophy or community prize failed with an error.
-- Slots, weights, credits, XP, the one-spin-per-completed-set rule and the draw are untouched.
CREATE OR REPLACE FUNCTION public.spin_collection_wheel(_context_key text, _context_label text DEFAULT NULL::text)
 RETURNS TABLE(slot_id uuid, label text, rarity text, reward_kind text, reward_slug text, credits integer, xp integer, icon text, color text, already_spun boolean, new_balance bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  total_w bigint;
  pick bigint;
  chosen public.collection_wheel_slots%ROWTYPE;
  existing public.collection_wheel_spins%ROWTYPE;
  ready_claim public.reward_claims%ROWTYPE;
  bal bigint;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _context_key IS NULL OR length(_context_key) = 0 THEN RAISE EXCEPTION 'Missing set'; END IF;

  -- one spin per completed set
  SELECT * INTO existing FROM public.collection_wheel_spins
    WHERE user_id = uid AND context_key = _context_key;
  IF existing.id IS NOT NULL THEN
    SELECT balance INTO bal FROM public.credit_wallets WHERE user_id = uid;
    RETURN QUERY SELECT existing.slot_id, existing.label, existing.rarity, existing.reward_kind,
      existing.reward_slug, existing.credits, existing.xp, existing.icon, '#7c7c8a'::text,
      true, COALESCE(bal, 0);
    RETURN;
  END IF;

  -- defense in depth: the set must be marked complete (ready/claimed) before spinning
  SELECT rc.* INTO ready_claim
    FROM public.reward_claims rc
    JOIN public.reward_definitions rd ON rd.id = rc.reward_def_id
   WHERE rc.user_id = uid
     AND rd.slug = 'set_completion'
     AND rc.context_key = _context_key
     AND rc.status IN ('ready_to_claim', 'claimed');
  IF ready_claim.id IS NULL THEN
    RAISE EXCEPTION 'This set is not complete yet';
  END IF;

  -- weighted-random pick from active slots
  SELECT COALESCE(SUM(weight), 0) INTO total_w FROM public.collection_wheel_slots WHERE is_active AND weight > 0;
  IF total_w = 0 THEN RAISE EXCEPTION 'No wheel rewards configured'; END IF;

  pick := floor(random() * total_w)::bigint;
  FOR chosen IN
    SELECT * FROM public.collection_wheel_slots WHERE is_active AND weight > 0 ORDER BY created_at
  LOOP
    IF pick < chosen.weight THEN EXIT; END IF;
    pick := pick - chosen.weight;
  END LOOP;

  -- grant credits
  IF chosen.credits <> 0 THEN
    PERFORM set_config('pullbid.trusted_credit_grant', 'on', true); bal := public.award_credits(chosen.credits::bigint, 'wheel_spin', _context_key, chosen.label);
  ELSE
    SELECT balance INTO bal FROM public.credit_wallets WHERE user_id = uid;
  END IF;

  -- grant XP
  IF chosen.xp > 0 THEN
    PERFORM public.award_xp(chosen.xp, 'wheel_spin', _context_key);
  END IF;

  -- grant cosmetic
  IF chosen.reward_slug IS NOT NULL AND chosen.reward_kind <> 'credits' AND chosen.reward_kind <> 'xp' THEN
    INSERT INTO public.user_rewards (user_id, reward_slug, quantity)
    VALUES (uid, chosen.reward_slug, 1)
    ON CONFLICT ON CONSTRAINT user_rewards_user_id_reward_slug_key DO UPDATE
      SET quantity = public.user_rewards.quantity + 1;
  END IF;

  -- log the spin (also enforces one-per-set via UNIQUE)
  INSERT INTO public.collection_wheel_spins (
    user_id, context_key, context_label, slot_id, label, rarity,
    reward_kind, reward_slug, credits, xp, icon
  ) VALUES (
    uid, _context_key, _context_label, chosen.id, chosen.label, chosen.rarity,
    chosen.reward_kind, chosen.reward_slug, chosen.credits, chosen.xp, chosen.icon
  );

  RETURN QUERY SELECT chosen.id, chosen.label, chosen.rarity, chosen.reward_kind,
    chosen.reward_slug, chosen.credits, chosen.xp, chosen.icon, chosen.color,
    false, COALESCE(bal, 0);
END;
$function$
;