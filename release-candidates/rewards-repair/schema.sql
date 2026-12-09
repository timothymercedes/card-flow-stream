-- P2-18 rewards repair. Adds two internal steps and seven triggers, and corrects five existing reward steps.
-- No XP amount, quest target, achievement, level rule or crate rule changes. No reward is granted for past activity.
-- Every reward trigger swallows its own failure so a badge can never block a bid, scan, follow, story, trade or payment.

-- Internal: XP for a named member, same arithmetic as award_xp. Browsers cannot call it.
CREATE FUNCTION public.reward_grant_xp(_user_id uuid, _amount integer, _reason text, _ref_id text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE prev_level INT; next_level INT; next_xp BIGINT;
BEGIN
  IF _user_id IS NULL OR _amount IS NULL OR _amount <= 0 THEN RETURN; END IF;
  INSERT INTO public.user_progression (user_id, xp, lifetime_xp, level)
  VALUES (_user_id, _amount, _amount, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET xp = GREATEST(0, public.user_progression.xp + _amount),
        lifetime_xp = public.user_progression.lifetime_xp + _amount,
        updated_at = now()
  RETURNING level, xp INTO prev_level, next_xp;
  next_level := public.xp_to_level(next_xp);
  IF next_level <> prev_level THEN
    UPDATE public.user_progression SET level = next_level WHERE user_id = _user_id;
  END IF;
  INSERT INTO public.xp_events (user_id, amount, reason, ref_id) VALUES (_user_id, _amount, _reason, _ref_id);
  IF next_level >= 10 THEN PERFORM public.unlock_achievement(_user_id, 'level_10'); END IF;
END $f$;
REVOKE ALL ON FUNCTION public.reward_grant_xp(uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_grant_xp(uuid, integer, text, text) TO service_role;

-- Internal: quest progress for a named member, same periods and one-time XP as bump_quest_progress.
-- Progress never passes the target, so repeated activity cannot inflate it.
CREATE FUNCTION public.reward_bump_quest(_user_id uuid, _slug text, _delta integer DEFAULT 1)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE q RECORD; pkey TEXT; row_id UUID; new_progress INT; was_complete BOOLEAN;
BEGIN
  IF _user_id IS NULL OR _delta IS NULL OR _delta <= 0 THEN RETURN; END IF;
  SELECT * INTO q FROM public.daily_quests WHERE slug = _slug AND is_active;
  IF NOT FOUND THEN RETURN; END IF;
  pkey := CASE WHEN q.kind = 'weekly' THEN to_char(now(), 'IYYY"-W"IW') ELSE to_char(CURRENT_DATE, 'YYYY-MM-DD') END;
  INSERT INTO public.user_quest_progress (user_id, quest_slug, period_key, progress)
  VALUES (_user_id, _slug, pkey, LEAST(q.target, _delta))
  ON CONFLICT (user_id, quest_slug, period_key) DO UPDATE
    SET progress = LEAST(q.target, public.user_quest_progress.progress + _delta), updated_at = now()
  RETURNING id, progress, (completed_at IS NOT NULL) INTO row_id, new_progress, was_complete;
  IF NOT was_complete AND new_progress >= q.target THEN
    UPDATE public.user_quest_progress SET completed_at = now(), claimed_at = now() WHERE id = row_id;
    PERFORM public.reward_grant_xp(_user_id, q.xp_reward, 'quest:' || _slug, pkey);
  END IF;
END $f$;
REVOKE ALL ON FUNCTION public.reward_bump_quest(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_bump_quest(uuid, text, integer) TO service_role;

-- Corrected: it called an XP step that does not exist, so no achievement could ever be earned and its callers failed.
CREATE OR REPLACE FUNCTION public.unlock_achievement(_user_id uuid, _slug text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE _ach_id uuid; _xp int; _inserted boolean := false;
BEGIN
  IF _user_id IS NULL THEN RETURN; END IF;
  SELECT id, xp_reward INTO _ach_id, _xp FROM public.achievements WHERE slug = _slug;
  IF _ach_id IS NULL THEN RETURN; END IF;
  INSERT INTO public.user_achievements (user_id, achievement_id) VALUES (_user_id, _ach_id)
  ON CONFLICT (user_id, achievement_id) DO NOTHING RETURNING true INTO _inserted;
  IF _inserted AND _xp > 0 THEN
    PERFORM public.reward_grant_xp(_user_id, _xp, 'achievement:' || _slug, _ach_id::text);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'unlock_achievement % for % skipped: %', _slug, _user_id, SQLERRM;
END $f$;

-- Corrected: it read a column the scan table does not have, so every package scan was refused.
CREATE OR REPLACE FUNCTION public.check_shipping_achievements()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE _count int;
BEGIN
  BEGIN
    IF NEW.order_id IS NULL OR NEW.scanned_by IS NULL THEN RETURN NEW; END IF;
    SELECT count(DISTINCT order_id) INTO _count FROM public.shipping_scans
      WHERE scanned_by = NEW.scanned_by AND order_id IS NOT NULL;
    IF _count >= 1 THEN PERFORM public.unlock_achievement(NEW.scanned_by, 'ship_first'); END IF;
    IF _count >= 10 THEN PERFORM public.unlock_achievement(NEW.scanned_by, 'ship_10'); END IF;
    IF _count >= 50 THEN PERFORM public.unlock_achievement(NEW.scanned_by, 'ship_50'); END IF;
    IF _count >= 250 THEN PERFORM public.unlock_achievement(NEW.scanned_by, 'ship_250'); END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $f$;

-- Corrected: it read a column the streak table does not have, so every bidding streak save was refused.
CREATE OR REPLACE FUNCTION public.check_combo_achievements()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  BEGIN
    IF NEW.combo_count >= 5 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_5'); END IF;
    IF NEW.combo_count >= 10 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_10'); END IF;
    IF NEW.combo_count >= 25 THEN PERFORM public.unlock_achievement(NEW.user_id, 'combo_25'); END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $f$;

-- Extended: the daily "Show up" quest and the 7 and 30 day streak achievements now follow the daily login.
CREATE OR REPLACE FUNCTION public.claim_daily_login()
RETURNS TABLE(streak integer, xp_awarded integer, already_claimed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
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
END $f$;

-- Extended: same 2 XP per own bid and "Throw a bid" quest, plus the bid-count achievements that had no trigger.
CREATE OR REPLACE FUNCTION public.award_bid_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE _n int;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.bidder_id THEN
    BEGIN
      PERFORM public.reward_grant_xp(NEW.bidder_id, 2, 'bid', NEW.stream_id::text);
      PERFORM public.reward_bump_quest(NEW.bidder_id, 'daily_bid', 1);
      SELECT count(*) INTO _n FROM public.live_bids WHERE bidder_id = NEW.bidder_id;
      IF _n >= 1 THEN PERFORM public.unlock_achievement(NEW.bidder_id, 'first_bid'); END IF;
      IF _n >= 10 THEN PERFORM public.unlock_achievement(NEW.bidder_id, 'bid_10'); END IF;
      IF _n >= 100 THEN PERFORM public.unlock_achievement(NEW.bidder_id, 'bid_100'); END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN NEW;
END $f$;

-- New: one trigger function for the quests and achievements that had nothing recording them.
CREATE FUNCTION public.reward_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE _seller uuid; _n int; _u uuid;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'live_stream_presence' THEN
      SELECT seller_id INTO _seller FROM public.live_streams WHERE id = NEW.stream_id;
      IF _seller IS NOT NULL AND _seller <> NEW.user_id THEN
        PERFORM public.reward_bump_quest(NEW.user_id, 'daily_watch', 1);
        IF EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = NEW.user_id AND f.followee_id = _seller AND f.notify_on_live) THEN
          PERFORM public.unlock_achievement(NEW.user_id, 'live_supporter');
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'follows' THEN
      PERFORM public.unlock_achievement(NEW.follower_id, 'first_follow');
    ELSIF TG_TABLE_NAME = 'stories' THEN
      PERFORM public.unlock_achievement(NEW.user_id, 'first_story');
    ELSIF TG_TABLE_NAME = 'trades' THEN
      IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
        FOREACH _u IN ARRAY ARRAY[NEW.from_user, NEW.to_user] LOOP
          SELECT count(*) INTO _n FROM public.trades WHERE status = 'completed' AND (from_user = _u OR to_user = _u);
          IF _n >= 1 THEN PERFORM public.unlock_achievement(_u, 'first_trade'); END IF;
          IF _n >= 25 THEN PERFORM public.unlock_achievement(_u, 'trade_master'); END IF;
        END LOOP;
      END IF;
    ELSIF TG_TABLE_NAME = 'orders' THEN
      -- Only a really paid, non-giveaway order counts, once, at the moment payment is stamped.
      IF NEW.paid_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.paid_at IS NULL) AND NOT COALESCE(NEW.is_giveaway, false)
         AND NEW.buyer_id IS DISTINCT FROM NEW.seller_id THEN
        PERFORM public.reward_bump_quest(NEW.buyer_id, 'weekly_purchase', 1);
        IF NEW.stream_id IS NOT NULL THEN
          SELECT count(*) INTO _n FROM public.orders WHERE buyer_id = NEW.buyer_id AND stream_id IS NOT NULL
            AND paid_at IS NOT NULL AND NOT COALESCE(is_giveaway, false);
          IF _n >= 1 THEN PERFORM public.unlock_achievement(NEW.buyer_id, 'first_win'); END IF;
          IF _n >= 10 THEN PERFORM public.unlock_achievement(NEW.buyer_id, 'win_10'); END IF;
        END IF;
        SELECT count(*) INTO _n FROM public.orders WHERE seller_id = NEW.seller_id AND paid_at IS NOT NULL
          AND NOT COALESCE(is_giveaway, false) AND buyer_id <> seller_id;
        IF _n >= 1 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'first_sale'); END IF;
        IF _n >= 25 THEN PERFORM public.unlock_achievement(NEW.seller_id, 'sale_25'); END IF;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.reward_activity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER reward_activity_presence AFTER INSERT ON public.live_stream_presence FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
CREATE TRIGGER reward_activity_follow AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
CREATE TRIGGER reward_activity_story AFTER INSERT ON public.stories FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
CREATE TRIGGER reward_activity_trade AFTER UPDATE OF status ON public.trades FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
CREATE TRIGGER reward_activity_order_insert AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
CREATE TRIGGER reward_activity_order_paid AFTER UPDATE OF paid_at ON public.orders FOR EACH ROW EXECUTE FUNCTION public.reward_activity();
