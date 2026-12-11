-- Exact copies of the live notice steps (read from the live database Dec 11 2026); the rehearsal starts from
-- these and run.sh checks the two it replaces against live-hashes.txt.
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
CREATE OR REPLACE FUNCTION public.match_wishlist_on_listing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE w RECORD; lprice numeric;
BEGIN
  IF NEW.is_demo THEN RETURN NEW; END IF;
  lprice := COALESCE(NEW.buy_now_price, NEW.price, NEW.current_bid, NEW.starting_bid);
  FOR w IN
    SELECT wi.* FROM public.wishlist_items wi
    WHERE wi.notify_sale = true
      AND wi.user_id <> NEW.seller_id
      AND (
        (wi.tcg_number IS NOT NULL AND NEW.tcg_number IS NOT NULL
          AND lower(trim(wi.tcg_number)) = lower(trim(NEW.tcg_number))
          AND (wi.set_name IS NULL OR NEW.tcg_set IS NULL
               OR lower(trim(wi.set_name)) = lower(trim(NEW.tcg_set))))
        OR (wi.tcg_number IS NULL AND length(trim(wi.name)) > 2
            AND NEW.title ILIKE '%' || wi.name || '%')
      )
      AND (wi.max_price IS NULL OR lprice IS NULL OR lprice <= wi.max_price)
  LOOP
    PERFORM public.notify_user(
      _user_id => w.user_id,
      _category => 'system',
      _body => 'A card on your wishlist "' || w.name || '" was just listed'
               || COALESCE(' for $' || lprice::text, '') || '.',
      _type => 'wishlist_match',
      _link => '/market/' || NEW.id);
  END LOOP;
  RETURN NEW;
END; $function$
;
CREATE OR REPLACE FUNCTION public.notify_saved_search_matches()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s record;
BEGIN
  FOR s IN SELECT * FROM public.saved_searches
    WHERE alerts_enabled AND user_id <> NEW.seller_id
      AND (query = '' OR NEW.title ILIKE '%' || query || '%')
      AND (max_price IS NULL OR COALESCE(NEW.price, NEW.starting_bid, 0) <= max_price)
      AND (last_alerted_at IS NULL OR last_alerted_at < now() - interval '10 minutes')
    LIMIT 200
  LOOP
    PERFORM public.notify_user(_user_id => s.user_id, _type => 'saved_search', _category => 'marketplace',
      _body => 'New match for "' || COALESCE(NULLIF(s.query,''),'your search') || '": ' || left(NEW.title, 80),
      _link => '/market/' || NEW.id);
    UPDATE public.saved_searches SET last_alerted_at = now() WHERE id = s.id;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $function$
;
