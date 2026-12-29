-- Security findings, Dec 29 2026. No row is changed, added or removed.
-- Browser callers are recognised by current_user (anon/authenticated); server jobs and reviewed definer steps pass.

-- 1. Username locks: nobody can open, redirect or override a review of their own account; an administrator's
--    exemption applies to other members' names only; a suspended member cannot rename themselves.
CREATE OR REPLACE FUNCTION public.account_investigations_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('anon','authenticated') THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.user_id := OLD.user_id; NEW.opened_by := OLD.opened_by; NEW.created_at := OLD.created_at;
      IF ROW(NEW.override_at, NEW.override_by, NEW.override_reason) IS DISTINCT FROM ROW(OLD.override_at, OLD.override_by, OLD.override_reason) THEN
        NEW.override_by := auth.uid();
      END IF;
    ELSE
      NEW.opened_by := auth.uid();
      IF NEW.override_at IS NOT NULL THEN NEW.override_by := auth.uid(); END IF;
    END IF;
    IF NEW.user_id IS NOT DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'You cannot open or change a review of your own account' USING ERRCODE = '42501';
    END IF;
  END IF;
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
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.id = auth.uid() AND public.is_user_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'Name changes are locked for this account (%).', 'suspended' USING ERRCODE='P0001';
  END IF;
  IF public.has_role(auth.uid(),'owner') OR (public.has_role(auth.uid(),'admin') AND NEW.id IS DISTINCT FROM auth.uid()) THEN RETURN NEW; END IF;
  _elig := public.username_change_eligibility(NEW.id);
  IF NOT (_elig->>'allowed')::boolean THEN
    RAISE EXCEPTION 'Name changes are locked for this account (%).', _elig->>'reason' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $function$;

-- 2. Bazaar prices: only the store owner, a store administrator or platform management sets or changes a price.
CREATE FUNCTION public.bazaar_variant_price_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE _store uuid;
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.product_id = OLD.product_id AND NEW.price_cents = OLD.price_cents
     AND NEW.compare_at_cents IS NOT DISTINCT FROM OLD.compare_at_cents THEN RETURN NEW; END IF;
  SELECT p.store_id INTO _store FROM public.bazaar_products p WHERE p.id = NEW.product_id;
  IF _store IS NULL OR NOT (public.bazaar_store_role_in(_store, auth.uid(), ARRAY['owner','admin']) OR public.is_bazaar_admin(auth.uid())) THEN
    RAISE EXCEPTION 'Only the store owner or a store administrator can set prices' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER a_bazaar_variant_price_guard BEFORE INSERT OR UPDATE ON public.bazaar_product_variants
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_variant_price_guard();

-- 3. Auction queue: an item can only sit in the host's own show, and other members read it only while that
--    show is open to them and has not ended (host, winner and buyer keep their own records).
CREATE FUNCTION public.security_queue_show_owned(_stream uuid, _show uuid, _host uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream AND s.seller_id = _host)
     AND (_show IS NULL OR EXISTS (SELECT 1 FROM public.scheduled_shows h WHERE h.id = _show AND h.seller_id = _host))
$function$;
CREATE FUNCTION public.security_queue_show_open(_stream uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
  SELECT public.security_review_stream_can_read(_stream)
     AND EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream AND s.status IS DISTINCT FROM 'ended' AND s.ended_at IS NULL)
$function$;
REVOKE EXECUTE ON FUNCTION public.security_queue_show_owned(uuid, uuid, uuid), public.security_queue_show_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.security_queue_show_owned(uuid, uuid, uuid), public.security_queue_show_open(uuid) TO authenticated, service_role;

-- A member with an offer on an item keeps reading it (to cancel or answer a counteroffer) after the show ends.
CREATE FUNCTION public.security_queue_offer_party(_item uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.queue_offers o WHERE o.queue_item_id = _item AND o.buyer_id = auth.uid())
$function$;
REVOKE EXECUTE ON FUNCTION public.security_queue_offer_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.security_queue_offer_party(uuid) TO authenticated, service_role;

CREATE FUNCTION public.security_queue_show_owner_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND ROW(NEW.host_id, NEW.stream_id, NEW.scheduled_show_id) IS NOT DISTINCT FROM ROW(OLD.host_id, OLD.stream_id, OLD.scheduled_show_id) THEN RETURN NEW; END IF;
  IF NOT public.security_queue_show_owned(NEW.stream_id, NEW.scheduled_show_id, NEW.host_id) THEN
    RAISE EXCEPTION 'Queue items can only be placed in your own show' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER a_security_queue_show_owner_guard BEFORE INSERT OR UPDATE ON public.auction_queue
  FOR EACH ROW EXECUTE FUNCTION public.security_queue_show_owner_guard();

DROP POLICY "queue viewable by signed-in or host" ON public.auction_queue;
CREATE POLICY "queue viewable by signed-in or host" ON public.auction_queue FOR SELECT TO authenticated USING (
  host_id = (SELECT auth.uid()) OR winner_id = (SELECT auth.uid()) OR sold_to = (SELECT auth.uid())
  OR (status = ANY (ARRAY['queued','running','sold','finished','ended','completed']) AND public.security_queue_show_open(stream_id))
  OR public.security_queue_offer_party(id));

-- 4. Arena badges (retired feature): each member reads only their own.
DROP POLICY "Arena badges visible unless blocked" ON public.arena_badges;
CREATE POLICY "Members read own arena badges" ON public.arena_badges FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- 5. Account holds: read by administrators and the Owner only (members still read their own).
DROP POLICY "Staff view all holds" ON public.account_holds;
CREATE POLICY "Staff view all holds" ON public.account_holds FOR SELECT TO authenticated USING (
  (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)));

-- 6. Buyer restrictions and the buyer review queue: who acted is recorded by the database, and a review cannot be
--    pointed at another member.
CREATE FUNCTION public.buyer_restrictions_attribution() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid(); NEW.created_at := now();
    NEW.cleared_by := CASE WHEN NEW.cleared_at IS NOT NULL THEN auth.uid() END;
  ELSE
    NEW.user_id := OLD.user_id; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
    IF ROW(NEW.cleared_at, NEW.cleared_by) IS DISTINCT FROM ROW(OLD.cleared_at, OLD.cleared_by) THEN
      NEW.cleared_by := CASE WHEN NEW.cleared_at IS NOT NULL THEN auth.uid() END;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER a_buyer_restrictions_attribution BEFORE INSERT OR UPDATE ON public.buyer_restrictions
  FOR EACH ROW EXECUTE FUNCTION public.buyer_restrictions_attribution();

CREATE FUNCTION public.buyer_review_queue_binding() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  NEW.buyer_id := OLD.buyer_id; NEW.reason := OLD.reason; NEW.unpaid_strikes := OLD.unpaid_strikes; NEW.created_at := OLD.created_at;
  IF ROW(NEW.status, NEW.resolved_by, NEW.resolved_at, NEW.resolution_notes) IS DISTINCT FROM ROW(OLD.status, OLD.resolved_by, OLD.resolved_at, OLD.resolution_notes) THEN
    NEW.resolved_by := CASE WHEN NEW.status IS DISTINCT FROM 'pending' THEN auth.uid() END;
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER a_buyer_review_queue_binding BEFORE UPDATE ON public.buyer_review_queue
  FOR EACH ROW EXECUTE FUNCTION public.buyer_review_queue_binding();

-- 7. Evidence: the upload time is the database's.
CREATE FUNCTION public.moderation_evidence_stamp() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN NEW.created_at := now(); ELSE NEW.created_at := OLD.created_at; NEW.uploaded_by := OLD.uploaded_by; END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER a_moderation_evidence_stamp BEFORE INSERT OR UPDATE ON public.moderation_evidence
  FOR EACH ROW EXECUTE FUNCTION public.moderation_evidence_stamp();

-- 8. Live chat: the posting time is the database's (rate limit and slow mode).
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
  -- The posting time is the database's, never the sender's, so limits cannot be skipped with an old time.
  NEW.created_at := now();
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

-- 9. Daily login reward: one claim at a time per member.
CREATE OR REPLACE FUNCTION public.claim_daily_login()
 RETURNS TABLE(streak integer, xp_awarded integer, already_claimed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid UUID := auth.uid(); prev_date DATE; prev_streak INT := 0; new_streak INT := 1; reward INT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  -- One claim at a time per member: a second simultaneous call waits and then sees today's claim.
  PERFORM pg_advisory_xact_lock(hashtextextended('claim_daily_login:' || uid::text, 0));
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
