CREATE OR REPLACE FUNCTION public.open_daily_crate()
 RETURNS TABLE(reward_slug text, reward_name text, kind text, rarity text, value text, icon text, xp_bonus integer, already_opened boolean, is_new boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid UUID := auth.uid();
  last_date DATE;
  total_w BIGINT;
  pick BIGINT;
  chosen RECORD;
  newly BOOLEAN := false;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT last_opened_date INTO last_date FROM public.user_crate_state WHERE user_id = uid;

  IF last_date = CURRENT_DATE THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 0, true, false;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(weight), 0) INTO total_w FROM public.crate_rewards WHERE is_active;
  IF total_w = 0 THEN RAISE EXCEPTION 'No rewards configured'; END IF;

  pick := floor(random() * total_w)::bigint;
  FOR chosen IN
    SELECT * FROM public.crate_rewards WHERE is_active ORDER BY created_at
  LOOP
    IF pick < chosen.weight THEN EXIT; END IF;
    pick := pick - chosen.weight;
  END LOOP;

  -- record crate open
  INSERT INTO public.user_crate_state (user_id, last_opened_date, total_opened)
  VALUES (uid, CURRENT_DATE, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET last_opened_date = CURRENT_DATE,
        total_opened = public.user_crate_state.total_opened + 1,
        updated_at = now();

  -- grant the cosmetic (track new vs duplicate)
  IF chosen.kind <> 'xp' THEN
    INSERT INTO public.user_rewards (user_id, reward_slug, quantity)
    VALUES (uid, chosen.slug, 1)
    ON CONFLICT (user_id, reward_slug) DO UPDATE
      SET quantity = public.user_rewards.quantity + 1;
    GET DIAGNOSTICS newly = ROW_COUNT;
    -- determine if this was the first time owning it
    SELECT (quantity = 1) INTO newly FROM public.user_rewards
      WHERE user_id = uid AND reward_slug = chosen.slug;
  END IF;

  -- award bonus XP (always at least a small base for opening)
  PERFORM public.award_xp(GREATEST(10, chosen.xp_bonus), 'crate:' || chosen.slug, CURRENT_DATE::text);

  RETURN QUERY SELECT chosen.slug, chosen.name, chosen.kind, chosen.rarity,
                      chosen.value, chosen.icon, GREATEST(10, chosen.xp_bonus), false, newly;
END;
$function$
;
