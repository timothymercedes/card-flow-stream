-- Rehearsal only: returns the structure to the pre-repair state. Not for production (it would break package scans again).
DROP TRIGGER reward_activity_presence ON public.live_stream_presence; DROP TRIGGER reward_activity_follow ON public.follows; DROP TRIGGER reward_activity_story ON public.stories; DROP TRIGGER reward_activity_trade ON public.trades; DROP TRIGGER reward_activity_order_insert ON public.orders; DROP TRIGGER reward_activity_order_paid ON public.orders;
DROP FUNCTION public.reward_activity();
CREATE OR REPLACE FUNCTION public.award_bid_progress()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.bidder_id THEN
    BEGIN
      PERFORM public.award_xp(2, 'bid', NEW.stream_id::text);
      PERFORM public.bump_quest_progress('daily_bid', 1);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.check_combo_achievements()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.current_streak >= 5 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_5'); END IF;
  IF NEW.current_streak >= 10 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_10'); END IF;
  IF NEW.current_streak >= 25 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_25'); END IF;
  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.check_shipping_achievements()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _count int;
BEGIN
  IF NEW.scan_type IS DISTINCT FROM 'packed' THEN RETURN NEW; END IF;

  SELECT count(*) INTO _count
  FROM public.shipping_scans
  WHERE seller_id = NEW.seller_id AND scan_type = 'packed';

  IF _count >= 1 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'ship_first'); END IF;
  IF _count >= 10 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'ship_10'); END IF;
  IF _count >= 50 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'ship_50'); END IF;
  IF _count >= 250 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'ship_250'); END IF;

  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.claim_daily_login()
 RETURNS TABLE(streak integer, xp_awarded integer, already_claimed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid UUID := auth.uid();
  prev_date DATE;
  prev_streak INT := 0;
  new_streak INT := 1;
  reward INT;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT last_login_date, login_streak
    INTO prev_date, prev_streak
  FROM public.user_progression WHERE user_id = uid;

  IF prev_date = CURRENT_DATE THEN
    RETURN QUERY SELECT prev_streak, 0, true;
    RETURN;
  END IF;

  IF prev_date = CURRENT_DATE - INTERVAL '1 day' THEN
    new_streak := COALESCE(prev_streak, 0) + 1;
  ELSE
    new_streak := 1;
  END IF;

  -- reward grows with streak, caps at 200xp
  reward := LEAST(200, 25 + (new_streak * 10));

  INSERT INTO public.user_progression (user_id, last_login_date, login_streak, longest_login_streak)
  VALUES (uid, CURRENT_DATE, new_streak, new_streak)
  ON CONFLICT (user_id) DO UPDATE
    SET last_login_date = CURRENT_DATE,
        login_streak = new_streak,
        longest_login_streak = GREATEST(public.user_progression.longest_login_streak, new_streak),
        updated_at = now();

  PERFORM public.award_xp(reward, 'daily_login', new_streak::text);

  RETURN QUERY SELECT new_streak, reward, false;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.unlock_achievement(_user_id uuid, _slug text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _ach_id uuid;
  _xp int;
  _inserted boolean := false;
BEGIN
  SELECT id, xp_reward INTO _ach_id, _xp
  FROM public.achievements WHERE slug = _slug;
  IF _ach_id IS NULL THEN RETURN; END IF;

  INSERT INTO public.user_achievements (user_id, achievement_id)
  VALUES (_user_id, _ach_id)
  ON CONFLICT (user_id, achievement_id) DO NOTHING
  RETURNING true INTO _inserted;

  IF _inserted AND _xp > 0 THEN
    PERFORM public.award_xp(_user_id, _xp, 'achievement:' || _slug, _ach_id);
  END IF;
END;
$function$
;
DROP FUNCTION public.reward_bump_quest(uuid, text, integer); DROP FUNCTION public.reward_grant_xp(uuid, integer, text, text);
