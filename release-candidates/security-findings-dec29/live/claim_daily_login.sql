CREATE OR REPLACE FUNCTION public.claim_daily_login()
 RETURNS TABLE(streak integer, xp_awarded integer, already_claimed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid UUID := auth.uid(); prev_date DATE; prev_streak INT := 0; new_streak INT := 1; reward INT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT last_login_date, login_streak INTO prev_date, prev_streak FROM public.user_progression WHERE user_id = uid;
  IF prev_date = CURRENT_DATE THEN RETURN QUERY SELECT prev_streak, 0, true; RETURN; END IF;
  IF prev_date = CURRENT_DATE - INTERVAL '1 day' THEN new_streak := COALESCE(prev_streak, 0) + 1; ELSE new_streak := 1; END IF;
  reward := LEAST(200, 25 + (new_streak * 10));
  INSERT INTO public.user_progression (user_id, last_login_date, login_streak, longest_login_streak)
  VALUES (uid, CURRENT_DATE, new_streak, new_streak)
  ON CONFLICT (user_id) DO UPDATE
    SET last_login_date = CURRENT_DATE, login_streak = new_streak,
        longest_login_streak = GREATEST(public.user_progression.longest_login_streak, new_streak), updated_at = now();
  PERFORM public.award_xp(reward, 'daily_login', new_streak::text);
  BEGIN
    PERFORM public.reward_bump_quest(uid, 'daily_login', 1);
    IF new_streak >= 7 THEN PERFORM public.unlock_achievement(uid, 'streak_7'); END IF;
    IF new_streak >= 30 THEN PERFORM public.unlock_achievement(uid, 'streak_30'); END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN QUERY SELECT new_streak, reward, false;
END $function$;
