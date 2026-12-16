-- Rollback: restores the ten steps exactly as they ran before the repair (this brings the fault back). Removes no record.
CREATE OR REPLACE FUNCTION public.admin_set_verification_status(_target_user uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid(); _username text;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner') OR public.has_role(_caller,'moderator')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  IF _status NOT IN ('approved','denied','reverify_required','pending') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _target_user;

  UPDATE public.profiles
  SET verification_status = _status,
      verified_at = CASE WHEN _status = 'approved' THEN COALESCE(verified_at, now()) ELSE verified_at END,
      live_verified = CASE WHEN _status = 'approved' THEN true
                           WHEN _status IN ('denied','reverify_required') THEN false
                           ELSE live_verified END,
      seller_status = CASE
        WHEN _status = 'approved' AND seller_status IN ('pending','none') THEN 'approved'
        WHEN _status = 'denied' AND seller_status = 'pending' THEN 'denied'
        WHEN _status = 'reverify_required' AND seller_status = 'approved' THEN 'pending'
        ELSE seller_status END,
      verification_reason = _reason,
      verification_history = verification_history || jsonb_build_object(
        'event',_status,'by',_caller,'reason',_reason,'at',now()
      )
  WHERE id = _target_user;

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (
    _target_user, _caller,
    'verification_' || _status,
    CASE _status
      WHEN 'approved' THEN '✅ Your account is verified! You can now host & sell.'
      WHEN 'denied' THEN '❌ Verification denied' || COALESCE(': ' || _reason, '')
      WHEN 'reverify_required' THEN '⚠️ Re-verification required' || COALESCE(': ' || _reason, '')
      ELSE 'Verification updated'
    END,
    '/profile'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.live_evidence_sweep_missing()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _from timestamptz; _n integer := 0; _o record; _staff uuid;
BEGIN
  SELECT missing_sweep_from INTO _from FROM public.live_sale_evidence_config;
  IF _from IS NULL THEN RETURN 0; END IF;
  FOR _o IN SELECT o.id FROM public.orders o LEFT JOIN public.live_sale_evidence_orders s ON s.order_id = o.id
    WHERE o.stream_id IS NOT NULL AND o.created_at >= _from AND o.created_at < now() - interval '15 minutes'
      AND (s.order_id IS NULL OR s.photo_status = 'pending' OR s.video_status = 'pending') LIMIT 500
  LOOP
    PERFORM public.live_evidence_refresh_summary(_o.id);
    UPDATE public.live_sale_evidence_orders SET
      photo_status = CASE WHEN photo_status = 'pending' THEN 'missing' ELSE photo_status END,
      video_status = CASE WHEN video_status = 'pending' THEN 'missing' ELSE video_status END, updated_at = now()
    WHERE order_id = _o.id;
  END LOOP;
  UPDATE public.live_sale_evidence_orders SET staff_notified_at = now()
    WHERE staff_notified_at IS NULL AND (photo_status = 'missing' OR video_status IN ('missing','failed'));
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 THEN
    FOR _staff IN SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('owner','admin') LOOP
      INSERT INTO public.notifications (user_id, type, body, link)
        VALUES (_staff, 'evidence_missing', _n || ' live sale(s) are missing photo or video evidence.', '/admin/sale-evidence?view=missing');
    END LOOP;
  END IF;
  RETURN _n;
END $function$;

CREATE OR REPLACE FUNCTION public.notify_payout_reviewers(_body text, _link text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('owner','admin') LOOP
    PERFORM public.notify_user(_user_id => r.user_id, _type => 'payout_review', _category => 'security',
                               _body => _body, _link => _link);
  END LOOP;
END $function$;

CREATE OR REPLACE FUNCTION public.send_welcome_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.notifications (user_id, type, body, link)
  VALUES (NEW.id, 'welcome', 'Welcome to PullBid Live! 🎉 Your collector journey starts now — set up your profile, add your first item to your Vault, and catch a live show.', '/onboarding');
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.trade_notify_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE msg text; who uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    msg := CASE NEW.status WHEN 'accepted' THEN 'Your trade was accepted — time to ship!' WHEN 'shipped' THEN 'Both sides of your trade have shipped.'
      WHEN 'completed' THEN 'Trade complete! Both sides confirmed receipt.' WHEN 'cancelled' THEN 'A trade was cancelled and your cards were unlocked.' ELSE NULL END;
    IF msg IS NOT NULL THEN
      FOREACH who IN ARRAY ARRAY[NEW.from_user, NEW.to_user] LOOP
        PERFORM public.notify_user(_user_id => who, _type => 'trade_' || NEW.status, _category => 'trades', _body => msg, _link => '/trades');
      END LOOP;
    END IF;
  END IF;
  IF NEW.from_shipped_at IS NOT NULL AND OLD.from_shipped_at IS NULL THEN
    PERFORM public.notify_user(_user_id => NEW.to_user, _type => 'trade_shipped', _category => 'trades', _body => 'Your trade partner shipped their cards. Tracking is on your trade.', _link => '/trades');
  END IF;
  IF NEW.to_shipped_at IS NOT NULL AND OLD.to_shipped_at IS NULL THEN
    PERFORM public.notify_user(_user_id => NEW.from_user, _type => 'trade_shipped', _category => 'trades', _body => 'Your trade partner shipped their cards. Tracking is on your trade.', _link => '/trades');
  END IF;
  IF NEW.from_received_at IS NOT NULL AND OLD.from_received_at IS NULL THEN
    PERFORM public.notify_user(_user_id => NEW.to_user, _type => 'trade_received', _category => 'trades', _body => 'Your trade partner confirmed they received your cards.', _link => '/trades');
  END IF;
  IF NEW.to_received_at IS NOT NULL AND OLD.to_received_at IS NULL THEN
    PERFORM public.notify_user(_user_id => NEW.from_user, _type => 'trade_received', _category => 'trades', _body => 'Your trade partner confirmed they received your cards.', _link => '/trades');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- notifications never block a trade change
END $function$;

CREATE OR REPLACE FUNCTION public.record_unpaid_auction_win(_buyer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _strikes int; _distinct_streams int; _restricted boolean := false;
BEGIN
  IF _buyer_id IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE public.profiles SET unpaid_strikes=COALESCE(unpaid_strikes,0)+1 WHERE id=_buyer_id RETURNING unpaid_strikes INTO _strikes;
  SELECT COUNT(DISTINCT stream_id) INTO _distinct_streams FROM public.orders WHERE buyer_id=_buyer_id AND payment_status='failed' AND stream_id IS NOT NULL;
  IF _strikes >= 10 AND _distinct_streams >= 10 THEN
    UPDATE public.profiles SET bid_restricted_until = now() + interval '30 days',
      bid_restricted_reason = 'Auto: 10+ unpaid auction wins across 10+ streams'
     WHERE id=_buyer_id AND (bid_restricted_until IS NULL OR bid_restricted_until < now() + interval '30 days');
    INSERT INTO public.buyer_review_queue (buyer_id, reason, unpaid_strikes) VALUES (_buyer_id, 'auto_unpaid_threshold', _strikes);
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
    VALUES (_buyer_id, _buyer_id, 'account_restricted',
      '⛔ Your account is on hold due to repeated unpaid auction wins. Resolve outstanding orders or contact support.', '/orders');
    _restricted := true;
  END IF;
  RETURN jsonb_build_object('ok', true, 'strikes', _strikes, 'distinct_streams', _distinct_streams, 'restricted', _restricted);
END $function$;

CREATE OR REPLACE FUNCTION public.trade_issue_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t record; who uuid;
BEGIN
  SELECT from_user, to_user INTO t FROM trades WHERE id = NEW.trade_id;
  IF TG_OP = 'INSERT' THEN
    FOREACH who IN ARRAY ARRAY[t.from_user, t.to_user] LOOP
      PERFORM public.notify_user(_user_id => who, _type => 'trade_issue', _category => 'trades', _body => 'An issue was reported on your trade. It stays open until resolved.', _link => '/trades');
    END LOOP;
    FOR who IN SELECT user_id FROM user_roles WHERE role IN ('owner','admin') LOOP
      PERFORM public.notify_user(_user_id => who, _type => 'trade_issue', _category => 'admin', _body => 'A PB Trade issue needs review.', _link => '/admin/trades');
    END LOOP;
  ELSIF NEW.resolved_at IS NOT NULL AND OLD.resolved_at IS NULL THEN
    FOREACH who IN ARRAY ARRAY[t.from_user, t.to_user] LOOP
      PERFORM public.notify_user(_user_id => who, _type => 'trade_issue_resolved', _category => 'trades', _body => 'An issue on your trade was resolved.', _link => '/trades');
    END LOOP;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.admin_waive_buyer_restriction(_buyer uuid, _notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _c uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(_c,'admin') OR public.has_role(_c,'owner') OR public.has_role(_c,'moderator')) THEN RAISE EXCEPTION 'Insufficient permissions'; END IF;
  UPDATE public.profiles SET bid_restricted_until=NULL, bid_restricted_reason=NULL, unpaid_strikes=0 WHERE id=_buyer;
  UPDATE public.buyer_review_queue SET status='waived', resolved_by=_c, resolved_at=now(), resolution_notes=_notes WHERE buyer_id=_buyer AND status='pending';
  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (_buyer, _c, 'account_restored', '✅ Your account restriction has been lifted. You can bid again.', '/');
END $function$;

CREATE OR REPLACE FUNCTION public.match_wishlist_on_trade()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE w RECORD; uname text; became boolean;
BEGIN
  became := (NEW.accept_trades OR NEW.trade_plus_cash OR NEW.accept_offers)
    AND NOT (COALESCE(OLD.accept_trades,false) OR COALESCE(OLD.trade_plus_cash,false) OR COALESCE(OLD.accept_offers,false));
  IF NOT became OR NEW.is_sold THEN RETURN NEW; END IF;
  SELECT username INTO uname FROM public.profiles WHERE id = NEW.user_id;
  FOR w IN
    SELECT wi.* FROM public.wishlist_items wi
    WHERE wi.notify_trade = true
      AND wi.user_id <> NEW.user_id
      AND (
        (wi.tcg_number IS NOT NULL AND NEW.tcg_number IS NOT NULL
          AND lower(trim(wi.tcg_number)) = lower(trim(NEW.tcg_number))
          AND (wi.set_name IS NULL OR NEW.tcg_set IS NULL
               OR lower(trim(wi.set_name)) = lower(trim(NEW.tcg_set))))
        OR (wi.tcg_number IS NULL AND length(trim(wi.name)) > 2
            AND NEW.name ILIKE '%' || wi.name || '%')
      )
  LOOP
    PERFORM public.notify_user(
      _user_id => w.user_id,
      _category => 'system',
      _body => 'A wishlist card "' || w.name || '" is now available for trade.',
      _type => 'wishlist_trade',
      _link => COALESCE('/seller/' || uname, '/trades'));
  END LOOP;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.support_message_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _owner uuid;
  _subject text;
BEGIN
  IF NEW.is_staff = true THEN
    SELECT user_id, subject INTO _owner, _subject
      FROM public.support_tickets WHERE id = NEW.ticket_id;
    IF _owner IS NOT NULL AND _owner <> NEW.sender_id THEN
      INSERT INTO public.notifications (user_id, sender_id, type, body, link)
      VALUES (
        _owner, NEW.sender_id, 'support_reply',
        'Support replied: ' || COALESCE(LEFT(_subject, 80), 'your ticket'),
        '/?ticket=' || NEW.ticket_id::text
      );
    END IF;
  END IF;
  -- Bump ticket updated_at
  UPDATE public.support_tickets SET updated_at = now() WHERE id = NEW.ticket_id;
  RETURN NEW;
END;
$function$;

