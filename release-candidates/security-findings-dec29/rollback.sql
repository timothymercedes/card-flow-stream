-- Restores exactly what ran before apply.sql. No row is changed, added or removed.
DROP TRIGGER a_bazaar_variant_price_guard ON public.bazaar_product_variants;
DROP TRIGGER a_security_queue_show_owner_guard ON public.auction_queue;
DROP TRIGGER a_buyer_restrictions_attribution ON public.buyer_restrictions;
DROP TRIGGER a_buyer_review_queue_binding ON public.buyer_review_queue;
DROP TRIGGER a_moderation_evidence_stamp ON public.moderation_evidence;
DROP POLICY "queue viewable by signed-in or host" ON public.auction_queue;
CREATE POLICY "queue viewable by signed-in or host" ON public.auction_queue FOR SELECT TO authenticated USING (
  (host_id = auth.uid()) OR (winner_id = auth.uid()) OR (sold_to = auth.uid()) OR ((auth.uid() IS NOT NULL) AND (status = ANY (ARRAY['queued'::text, 'running'::text, 'sold'::text, 'finished'::text, 'ended'::text, 'completed'::text]))));
DROP POLICY "Members read own arena badges" ON public.arena_badges;
CREATE POLICY "Arena badges visible unless blocked" ON public.arena_badges FOR SELECT TO anon, authenticated USING (social_users_unblocked(user_id));
DROP POLICY "Staff view all holds" ON public.account_holds;
CREATE POLICY "Staff view all holds" ON public.account_holds FOR SELECT TO public USING (
  has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) OR has_role(auth.uid(), 'support'::app_role));
DROP FUNCTION public.bazaar_variant_price_guard(), public.security_queue_show_owner_guard(), public.security_queue_show_owned(uuid, uuid, uuid),
  public.security_queue_show_open(uuid), public.security_queue_offer_party(uuid), public.buyer_restrictions_attribution(), public.buyer_review_queue_binding(), public.moderation_evidence_stamp();
CREATE OR REPLACE FUNCTION public.account_investigations_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  IF NEW.status NOT IN ('active','closed') THEN RAISE EXCEPTION 'Invalid investigation status'; END IF;
  IF NEW.status = 'closed' AND (TG_OP = 'INSERT' OR OLD.status = 'active') THEN
    NEW.closed_at := COALESCE(NEW.closed_at, now());
    NEW.closed_by := COALESCE(NEW.closed_by, auth.uid());
    NEW.earliest_permitted_change_at := COALESCE(NEW.earliest_permitted_change_at, NEW.closed_at + interval '60 days');
  END IF;
  IF TG_OP = 'INSERT' THEN NEW.opened_by := COALESCE(NEW.opened_by, auth.uid()); END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.check_username_change_eligibility()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _elig jsonb;
BEGIN
  IF NEW.username IS NOT DISTINCT FROM OLD.username OR NEW.username IS NULL THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner') THEN RETURN NEW; END IF;
  _elig := public.username_change_eligibility(NEW.id);
  IF NOT (_elig->>'allowed')::boolean THEN
    RAISE EXCEPTION 'Name changes are locked for this account (%).', _elig->>'reason' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.chat_messages_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _is_staff boolean;
  _recent int;
  _profile_username text;
  _slow int;
  _parent public.chat_messages%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _is_staff := public.is_stream_staff(NEW.stream_id, _uid)
            OR public.has_role(_uid,'admin') OR public.has_role(_uid,'owner') OR public.has_role(_uid,'moderator');

  IF NOT _is_staff THEN
    NEW.user_id := _uid;
    NEW.is_system := false;
    NEW.is_announcement := false;
    NEW.is_hype := false;
    -- Force username from caller's profile to prevent impersonation
    SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
    IF _profile_username IS NULL THEN
      RAISE EXCEPTION 'Profile required to chat';
    END IF;
    NEW.username := _profile_username;
  ELSE
    IF NEW.user_id IS NOT NULL AND NEW.user_id <> _uid THEN
      RAISE EXCEPTION 'Cannot post as another user';
    END IF;
    -- For staff posting as themselves (non-system), enforce their own username
    IF NEW.user_id = _uid AND NOT NEW.is_system THEN
      SELECT username INTO _profile_username FROM public.profiles WHERE id = _uid;
      IF _profile_username IS NOT NULL THEN
        NEW.username := _profile_username;
      END IF;
    END IF;
  END IF;

  IF NEW.content IS NULL OR length(btrim(NEW.content)) = 0 OR length(NEW.content) > 500 THEN
    RAISE EXCEPTION 'Chat message must be 1..500 chars';
  END IF;

  SELECT count(*) INTO _recent FROM public.chat_messages
   WHERE user_id = _uid AND stream_id = NEW.stream_id AND created_at > now() - interval '1 minute';
  IF _recent >= 30 THEN
    RAISE EXCEPTION 'Slow down — chat rate limit reached';
  END IF;

  -- Fields only moderation actions may set.
  NEW.deleted_at := NULL; NEW.deleted_by := NULL; NEW.pinned_at := NULL; NEW.pinned_by := NULL; NEW.safety_flag := NULL;

  IF NOT _is_staff THEN
    -- Mute, timeout and ban are enforced here, not only on screen.
    IF public.comm_chat_restricted(NEW.stream_id, _uid) THEN
      RAISE EXCEPTION 'You can''t chat in this show right now';
    END IF;
    -- Slow mode (the automatic "joined" line does not count).
    IF NEW.content !~ '^👋 .* has joined the live$' THEN
      SELECT COALESCE(s.chat_slow_mode_sec, 0) INTO _slow FROM public.live_streams s WHERE s.id = NEW.stream_id;
      IF COALESCE(_slow, 0) > 0 AND EXISTS (SELECT 1 FROM public.chat_messages c
          WHERE c.stream_id = NEW.stream_id AND c.user_id = _uid AND c.content !~ '^👋 .* has joined the live$'
            AND c.created_at > now() - make_interval(secs => _slow)) THEN
        RAISE EXCEPTION 'Slow mode: wait a moment before chatting again';
      END IF;
    END IF;
    NEW.safety_flag := public.comm_safety_flag(NEW.content);
  END IF;

  -- Replies stay in the same show and cannot be used to reach someone who blocked you.
  IF NEW.reply_to_id IS NOT NULL THEN
    SELECT * INTO _parent FROM public.chat_messages c WHERE c.id = NEW.reply_to_id;
    IF NOT FOUND OR _parent.stream_id <> NEW.stream_id OR _parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'That comment is no longer available';
    END IF;
    IF _parent.user_id IS NOT NULL AND public.comm_users_blocked(_parent.user_id, _uid) THEN
      RAISE EXCEPTION 'You can''t reply to this person';
    END IF;
  END IF;

  -- Photos: only when the host allows them (staff always), and only from the sender's own folder.
  IF NEW.image_path IS NOT NULL THEN
    IF NEW.image_path !~ ('^live/' || NEW.stream_id::text || '/' || _uid::text || '/[A-Za-z0-9._-]{8,120}$') THEN
      RAISE EXCEPTION 'Photo must be in your own folder';
    END IF;
    IF NOT _is_staff AND NOT COALESCE((SELECT t.photos_enabled FROM public.stream_chat_settings t WHERE t.stream_id = NEW.stream_id), false) THEN
      RAISE EXCEPTION 'The host has not turned on photo sharing';
    END IF;
  END IF;

  RETURN NEW;
END; $function$;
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
