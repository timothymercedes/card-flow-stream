-- Daily Crate repair. Same prizes, same weights, same order, same XP; one existing step replaced, nothing else touched.
-- Fault: the result column "reward_slug" has the same name as the inventory column, so every badge, title, frame and
-- theme prize (about 65% of openings) failed with "column reference reward_slug is ambiguous" and the member saw an error.
-- Also closed: two simultaneous openings could both win, and a reply lost on a bad connection lost sight of the prize.
CREATE OR REPLACE FUNCTION public.open_daily_crate()
 RETURNS TABLE(reward_slug text, reward_name text, kind text, rarity text, value text, icon text, xp_bonus integer, already_opened boolean, is_new boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  uid UUID := auth.uid();
  total_w BIGINT;
  pick BIGINT;
  chosen RECORD;
  newly BOOLEAN := false;
  claimed INT := 0;
  bonus INT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  -- Claim today's opening in one step; a second simultaneous call waits here and then finds it taken.
  INSERT INTO public.user_crate_state AS s (user_id, last_opened_date, total_opened)
  VALUES (uid, CURRENT_DATE, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET last_opened_date = CURRENT_DATE, total_opened = s.total_opened + 1, updated_at = now()
    WHERE s.last_opened_date IS DISTINCT FROM CURRENT_DATE;
  GET DIAGNOSTICS claimed = ROW_COUNT;

  IF claimed = 0 THEN
    -- Already opened today: report today's prize from the member's own history, so a lost reply never hides it.
    RETURN QUERY
      SELECT c.slug, c.name, c.kind, c.rarity, c.value, c.icon, e.amount, true, false
      FROM public.xp_events e JOIN public.crate_rewards c ON e.reason = 'crate:' || c.slug
      WHERE e.user_id = uid AND e.ref_id = CURRENT_DATE::text
      ORDER BY e.created_at DESC LIMIT 1;
    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 0, true, false;
    END IF;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(r.weight), 0) INTO total_w FROM public.crate_rewards r WHERE r.is_active;
  IF total_w = 0 THEN RAISE EXCEPTION 'No rewards configured'; END IF;

  pick := floor(random() * total_w)::bigint;
  FOR chosen IN SELECT * FROM public.crate_rewards r WHERE r.is_active ORDER BY r.created_at LOOP
    IF pick < chosen.weight THEN EXIT; END IF;
    pick := pick - chosen.weight;
  END LOOP;

  IF chosen.kind <> 'xp' THEN
    INSERT INTO public.user_rewards AS ur (user_id, reward_slug, quantity)
    VALUES (uid, chosen.slug, 1)
    ON CONFLICT ON CONSTRAINT user_rewards_user_id_reward_slug_key DO UPDATE SET quantity = ur.quantity + 1
    RETURNING (ur.quantity = 1) INTO newly;
  END IF;

  bonus := GREATEST(10, chosen.xp_bonus);
  PERFORM public.award_xp(bonus, 'crate:' || chosen.slug, CURRENT_DATE::text);

  RETURN QUERY SELECT chosen.slug::text, chosen.name::text, chosen.kind::text, chosen.rarity::text,
                      chosen.value::text, chosen.icon::text, bonus, false, newly;
END;
$function$;
