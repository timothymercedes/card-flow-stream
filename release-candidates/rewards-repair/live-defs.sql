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
CREATE OR REPLACE FUNCTION public.award_xp(_amount integer, _reason text, _ref_id text DEFAULT NULL::text)
 RETURNS TABLE(new_xp bigint, new_level integer, leveled_up boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid UUID := auth.uid();
  prev_level INT;
  next_level INT;
  next_xp BIGINT;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF _amount IS NULL OR _amount = 0 THEN
    RAISE EXCEPTION 'Invalid xp amount';
  END IF;

  INSERT INTO public.user_progression (user_id, xp, lifetime_xp, level)
  VALUES (uid, GREATEST(0, _amount), GREATEST(0, _amount), 1)
  ON CONFLICT (user_id) DO UPDATE
    SET xp = GREATEST(0, public.user_progression.xp + _amount),
        lifetime_xp = public.user_progression.lifetime_xp + GREATEST(0, _amount),
        updated_at = now()
  RETURNING level, xp INTO prev_level, next_xp;

  next_level := public.xp_to_level(next_xp);
  IF next_level <> prev_level THEN
    UPDATE public.user_progression SET level = next_level WHERE user_id = uid;
  END IF;

  INSERT INTO public.xp_events (user_id, amount, reason, ref_id)
  VALUES (uid, _amount, _reason, _ref_id);

  RETURN QUERY SELECT next_xp, next_level, (next_level > prev_level);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.bump_quest_progress(_slug text, _delta integer DEFAULT 1)
 RETURNS TABLE(progress integer, target integer, completed boolean, xp_awarded integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid UUID := auth.uid();
  q RECORD;
  pkey TEXT;
  row_id UUID;
  new_progress INT;
  was_complete BOOLEAN;
  awarded INT := 0;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO q FROM public.daily_quests WHERE slug = _slug AND is_active;
  IF q IS NULL THEN RETURN; END IF;

  pkey := CASE WHEN q.kind = 'weekly'
               THEN to_char(now(), 'IYYY"-W"IW')
               ELSE to_char(CURRENT_DATE, 'YYYY-MM-DD') END;

  INSERT INTO public.user_quest_progress (user_id, quest_slug, period_key, progress)
  VALUES (uid, _slug, pkey, GREATEST(0, _delta))
  ON CONFLICT (user_id, quest_slug, period_key) DO UPDATE
    SET progress = public.user_quest_progress.progress + _delta,
        updated_at = now()
  RETURNING id, progress, (completed_at IS NOT NULL) INTO row_id, new_progress, was_complete;

  IF NOT was_complete AND new_progress >= q.target THEN
    UPDATE public.user_quest_progress
       SET completed_at = now(), claimed_at = now()
     WHERE id = row_id;
    PERFORM public.award_xp(q.xp_reward, 'quest:' || _slug, pkey);
    awarded := q.xp_reward;
  END IF;

  RETURN QUERY SELECT new_progress, q.target, (new_progress >= q.target), awarded;
END;
$function$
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
CREATE OR REPLACE FUNCTION public.xp_to_level(_xp bigint)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT GREATEST(1, FLOOR(SQRT(_xp::numeric / 100))::int + 1);
$function$
;
