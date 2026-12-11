-- Exact copies of the live steps this package relies on (read Dec 11 2026). Rehearsal only.
CREATE OR REPLACE FUNCTION public.is_user_suspended(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_suspensions
    WHERE user_id = _user_id AND active = true
      AND (expires_at IS NULL OR expires_at > now())
  );
$function$;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user_id AND r.role=_role AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(_user_id);
$function$;
CREATE OR REPLACE FUNCTION public.is_staff_member(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('owner','admin','moderator','support'))
$function$;
CREATE OR REPLACE FUNCTION public.get_notify_targets(_user_ids uuid[], _category text)
 RETURNS TABLE(user_id uuid, allow_push boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.user_id,
    (
      p.push_enabled
      AND CASE
        WHEN p.quiet_start IS NULL OR p.quiet_end IS NULL THEN true
        ELSE NOT (
          CASE
            WHEN p.quiet_start <= p.quiet_end THEN
              ((now() AT TIME ZONE p.timezone)::time) BETWEEN p.quiet_start AND p.quiet_end
            ELSE
              ((now() AT TIME ZONE p.timezone)::time) >= p.quiet_start
              OR ((now() AT TIME ZONE p.timezone)::time) <= p.quiet_end
          END
        )
      END
    ) AS allow_push
  FROM public.notification_preferences p
  WHERE p.user_id = ANY(_user_ids)
    AND p.inapp_enabled
    AND CASE _category
      WHEN 'live' THEN p.cat_live
      WHEN 'bids' THEN p.cat_bids
      WHEN 'orders' THEN p.cat_orders
      WHEN 'social' THEN p.cat_social
      WHEN 'seller' THEN p.cat_seller
      WHEN 'system' THEN p.cat_system
      ELSE true
    END;
END $function$;
CREATE OR REPLACE FUNCTION public.notifications_validate_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  recent_count int;
  allowed_types text[] := ARRAY[
    'won','sale','order','payment','payment_failed','payment_pending',
    'follow','new_follower','like','comment','mention','reply','dm','message',
    'collab_invite','collab_join','collab_request','collab_accepted',
    'giveaway','giveaway_win','tip','shoutout','ko_request','ko_accepted',
    'verification','verification_request','seller_agreement_reaccept','dispute','dispute_update',
    'dispute_opened','dispute_evidence_submitted','dispute_status_changed','dispute_escalated','dispute_resolved',
    'report_filed','report_resolved','admin_warning_issued','admin_note',
    'shipping','shipped','delivered','listing','listing_sold','offer',
    'system','announcement','warning','support',
    'seller_live','order_packed','order_ready_for_dropoff','order_shipped','order_delivered','order_cancelled'
  ];
BEGIN
  NEW.sender_id := auth.uid();
  IF NEW.body IS NULL OR length(NEW.body) = 0 OR length(NEW.body) > 500 THEN
    RAISE EXCEPTION 'Notification body must be 1..500 chars';
  END IF;
  IF NEW.type IS NULL OR length(NEW.type) > 32 THEN
    RAISE EXCEPTION 'Invalid notification type';
  END IF;
  IF NOT (NEW.type = ANY(allowed_types)) THEN
    RAISE EXCEPTION 'Notification type % is not allowed', NEW.type;
  END IF;
  IF NEW.link IS NOT NULL THEN
    IF length(NEW.link) > 200 THEN RAISE EXCEPTION 'Notification link too long'; END IF;
    IF left(NEW.link, 1) <> '/' THEN
      RAISE EXCEPTION 'Notification link must be an internal path starting with /';
    END IF;
  END IF;
  IF NEW.user_id = auth.uid() THEN RETURN NEW; END IF;

  -- "Now live" alerts: only to actual followers, max one per follower per 10 minutes; exempt from the general cap
  IF NEW.type = 'seller_live' THEN
    IF NOT EXISTS (SELECT 1 FROM public.follows WHERE follower_id = NEW.user_id AND followee_id = auth.uid()) THEN
      RAISE EXCEPTION 'Live alerts can only be sent to followers';
    END IF;
    IF EXISTS (SELECT 1 FROM public.notifications WHERE sender_id = auth.uid() AND user_id = NEW.user_id
               AND type = 'seller_live' AND created_at > now() - interval '10 minutes') THEN
      RETURN NULL; -- silently skip duplicate alert
    END IF;
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO recent_count FROM public.notifications
  WHERE sender_id = auth.uid() AND user_id <> auth.uid() AND type <> 'seller_live'
    AND created_at > now() - interval '1 hour';
  IF recent_count >= 60 THEN RAISE EXCEPTION 'Notification rate limit exceeded'; END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.staff_auth_role(_uid uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $function$;
CREATE OR REPLACE FUNCTION public.protect_owner_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.role = 'owner' THEN
    RAISE EXCEPTION 'Owner role cannot be removed';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'owner' AND NEW.role <> 'owner' THEN
    RAISE EXCEPTION 'Owner role cannot be changed';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;
CREATE OR REPLACE FUNCTION public.notify_user(_user_id uuid, _type text, _category text, _body text, _link text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _allowed boolean; _id uuid;
BEGIN
  IF _user_id IS NULL THEN RETURN NULL; END IF;
  SELECT TRUE INTO _allowed FROM public.get_notify_targets(ARRAY[_user_id], _category) LIMIT 1;
  IF NOT COALESCE(_allowed, false) THEN RETURN NULL; END IF;
  INSERT INTO public.notifications (user_id, type, body, link)
  VALUES (_user_id, _type, _body, _link)
  RETURNING id INTO _id;
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.get_follow_counts(_user uuid)
 RETURNS TABLE(followers bigint, following bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (SELECT count(*) FROM public.follows WHERE followee_id = _user),
         (SELECT count(*) FROM public.follows WHERE follower_id = _user)
$function$;
CREATE OR REPLACE FUNCTION public.notify_new_follower()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _follower_name text;
BEGIN
  SELECT username INTO _follower_name FROM public.profiles WHERE id = NEW.follower_id;
  PERFORM public.notify_user(
    NEW.followee_id, 'new_follower', 'social',
    COALESCE(_follower_name, 'Someone') || ' followed you',
    '/seller/' || COALESCE(_follower_name, NEW.follower_id::text)
  );
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.user_blocks_protect_admins()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.blocker_id = NEW.blocked_id THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;
  IF public.is_staff_member(NEW.blocked_id) THEN
    RAISE EXCEPTION 'Staff members cannot be blocked';
  END IF;
  RETURN NEW;
END;
$function$;

-- Live Dec 11 2026: the steps section 5 replaces.

CREATE OR REPLACE FUNCTION public.security_actor_active()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$function$;
