CREATE OR REPLACE FUNCTION public.add_business_days(_from timestamp with time zone, _days integer)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  d timestamptz := _from;
  added int := 0;
BEGIN
  WHILE added < _days LOOP
    d := d + interval '1 day';
    IF EXTRACT(ISODOW FROM d) < 6 THEN
      added := added + 1;
    END IF;
  END LOOP;
  RETURN d;
END $function$
;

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
END $function$
;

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
END $function$
;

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
END $function$
;

CREATE OR REPLACE FUNCTION public.order_cancellations_browser_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE _me uuid := auth.uid(); _buyer uuid; _seller uuid; _ostatus text; _staff boolean; _party boolean; _m jsonb; _old int; _new int;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT o.buyer_id, o.seller_id, o.status INTO _buyer, _seller, _ostatus FROM public.orders o WHERE o.id = NEW.order_id;
  _party := _me IN (_buyer, _seller);
  _staff := public.has_role(_me, 'owner'::public.app_role) OR public.has_role(_me, 'admin'::public.app_role);
  IF jsonb_typeof(NEW.messages) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Messages must be a list' USING ERRCODE = '42501'; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT coalesce(_party, false) OR NEW.requested_by IS DISTINCT FROM _me THEN
      RAISE EXCEPTION 'Only the buyer or seller of this order can ask to cancel it' USING ERRCODE = '42501';
    END IF;
    IF (NEW.requested_by_role IS DISTINCT FROM (CASE WHEN _me = _buyer THEN 'buyer' ELSE 'seller' END)) THEN
      RAISE EXCEPTION 'A cancellation request is made in your own role on the order' USING ERRCODE = '42501';
    END IF;
    IF NOT (NEW.status = 'pending' OR (NEW.status = 'cancelled' AND _me = _seller AND _ostatus = 'cancelled')) THEN
      RAISE EXCEPTION 'A new cancellation request starts waiting for an answer' USING ERRCODE = '42501';
    END IF;
    IF NEW.admin_requested OR NEW.admin_id IS NOT NULL OR NEW.admin_note IS NOT NULL THEN
      RAISE EXCEPTION 'Staff fields are set by PullBid Live' USING ERRCODE = '42501';
    END IF;
    IF jsonb_array_length(NEW.messages) > 1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.messages) m WHERE m ->> 'user_id' IS DISTINCT FROM _me::text) THEN
      RAISE EXCEPTION 'You can only add your own message' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now(); NEW.updated_at := now();
    NEW.resolved_at := CASE WHEN NEW.status = 'cancelled' THEN now() ELSE NULL END;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.requested_by_role IS DISTINCT FROM OLD.requested_by_role OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'The order, requester and reason of a cancellation request cannot be changed' USING ERRCODE = '42501';
  END IF;
  -- Messages only grow, and only with the signed-in person's own messages.
  _old := jsonb_array_length(OLD.messages); _new := jsonb_array_length(NEW.messages);
  IF _new < _old OR (_old > 0 AND (SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(NEW.messages) WITH ORDINALITY x(e, i) WHERE i <= _old) IS DISTINCT FROM OLD.messages) THEN
    RAISE EXCEPTION 'Earlier messages cannot be edited or removed' USING ERRCODE = '42501';
  END IF;
  FOR _m IN SELECT e FROM jsonb_array_elements(NEW.messages) WITH ORDINALITY x(e, i) WHERE i > _old LOOP
    IF _m ->> 'user_id' IS DISTINCT FROM _me::text THEN RAISE EXCEPTION 'You can only add your own message' USING ERRCODE = '42501'; END IF;
  END LOOP;
  IF OLD.status IN ('accepted', 'declined', 'cancelled', 'resolved') THEN
    IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
      RAISE EXCEPTION 'A finished cancellation request cannot be changed or reopened' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF coalesce(_party, false) THEN
    IF NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.admin_note IS DISTINCT FROM OLD.admin_note THEN
      RAISE EXCEPTION 'Staff fields are set by PullBid Live' USING ERRCODE = '42501';
    END IF;
    IF OLD.admin_requested AND NOT NEW.admin_requested THEN
      RAISE EXCEPTION 'A request for PullBid Live to step in cannot be taken back here' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'escalated' AND OLD.status = 'pending' AND NEW.admin_requested THEN
        NULL; -- either person may ask PullBid Live to step in
      ELSIF NEW.status = 'cancelled' AND OLD.status = 'pending' AND _me = OLD.requested_by THEN
        NULL; -- withdrawing your own request
      ELSIF NEW.status = 'declined' AND OLD.status = 'pending' AND _me <> OLD.requested_by THEN
        NULL; -- answering the other person's request
      ELSIF NEW.status = 'accepted' AND OLD.status = 'pending' AND _me <> OLD.requested_by AND _ostatus = 'cancelled' THEN
        NULL; -- accepted only once the order really has been cancelled by the existing cancel step
      ELSE
        RAISE EXCEPTION 'That answer to a cancellation request is not available to you' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.admin_requested AND NOT OLD.admin_requested THEN
      RAISE EXCEPTION 'Asking PullBid Live to step in also marks the request as escalated' USING ERRCODE = '42501';
    END IF;
  ELSIF _staff THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('accepted', 'declined', 'resolved') THEN
      RAISE EXCEPTION 'Staff decide a request as accepted, declined or resolved' USING ERRCODE = '42501';
    END IF;
    IF NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.admin_note IS DISTINCT FROM OLD.admin_note OR NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.admin_id := _me; -- a staff decision always carries the account that made it
    END IF;
  ELSE
    RAISE EXCEPTION 'Only the buyer, the seller or PullBid Live staff can change this request' USING ERRCODE = '42501';
  END IF;
  NEW.resolved_at := CASE WHEN NEW.status IN ('accepted', 'declined', 'cancelled', 'resolved') THEN now() ELSE OLD.resolved_at END;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.orders_set_shipping_due()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.payment_status = 'paid' AND NEW.paid_at IS NOT NULL
     AND NEW.shipping_due_at IS NULL
     AND NEW.status = 'pending'
     AND NOT EXISTS (SELECT 1 FROM public.order_pickup_details d WHERE d.order_id = NEW.id) THEN
    NEW.shipping_due_at := public.add_business_days(NEW.paid_at, 3);
  END IF;
  IF NEW.status IN ('shipped','delivered','cancelled') THEN
    NEW.is_late_shipment := COALESCE(NEW.is_late_shipment, false);
  END IF;
  RETURN NEW;
END $function$
;
