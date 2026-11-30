CREATE OR REPLACE FUNCTION public.apply_ai_shipment_scan(_code text, _kind text DEFAULT 'photo'::text, _suggested_status text DEFAULT 'ready_for_dropoff'::text, _carrier text DEFAULT NULL::text, _confidence numeric DEFAULT NULL::numeric, _metadata jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(order_id uuid, prev_status text, new_status text, result text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid; v_prev text; v_new text; v_rank int; v_prev_rank int;
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF _suggested_status NOT IN ('label_created','ready_for_dropoff','shipped','delivered') THEN
    _suggested_status := 'ready_for_dropoff';
  END IF;
  SELECT o.id, o.prep_status INTO v_order_id, v_prev
    FROM public.orders o WHERE o.tracking_number = _code AND o.seller_id = auth.uid()
    ORDER BY o.created_at DESC LIMIT 1;
  IF v_order_id IS NULL AND length(_code) >= 10 THEN
    SELECT o.id, o.prep_status INTO v_order_id, v_prev
      FROM public.orders o
      WHERE o.tracking_number IS NOT NULL
        AND (o.tracking_number ILIKE _code || '%' OR _code ILIKE o.tracking_number || '%')
        AND o.seller_id = auth.uid()
      ORDER BY o.created_at DESC LIMIT 1;
  END IF;
  IF v_order_id IS NULL THEN
    INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, carrier, suggested_status, ai_confidence, ai_metadata)
      VALUES (NULL, auth.uid(), _code, _kind,
        CASE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.tracking_number = _code) THEN 'mismatch' ELSE 'unmatched' END,
        _carrier, _suggested_status, _confidence, _metadata);
    order_id := NULL; prev_status := NULL; new_status := NULL; result := 'unmatched';
    RETURN NEXT; RETURN;
  END IF;
  v_prev_rank := CASE COALESCE(v_prev,'label_pending')
    WHEN 'label_pending' THEN 0 WHEN 'label_created' THEN 1
    WHEN 'prepared' THEN 2 WHEN 'packed' THEN 3
    WHEN 'ready_for_dropoff' THEN 4 WHEN 'shipped' THEN 5
    WHEN 'delivered' THEN 6 ELSE 0 END;
  v_rank := CASE _suggested_status
    WHEN 'label_created' THEN 1 WHEN 'ready_for_dropoff' THEN 4
    WHEN 'shipped' THEN 5 WHEN 'delivered' THEN 6 ELSE 4 END;
  v_new := CASE WHEN v_rank > v_prev_rank THEN _suggested_status ELSE v_prev END;
  UPDATE public.orders
    SET prep_status = v_new,
        tracking_number = COALESCE(tracking_number, _code),
        carrier = COALESCE(carrier, _carrier),
        packed_at = COALESCE(packed_at, CASE WHEN v_new IN ('packed','ready_for_dropoff','shipped','delivered') THEN now() END),
        ready_at = COALESCE(ready_at, CASE WHEN v_new IN ('ready_for_dropoff','shipped','delivered') THEN now() END),
        dropoff_scanned_at = COALESCE(dropoff_scanned_at, CASE WHEN v_new IN ('shipped','delivered') THEN now() END),
        shipped_at = COALESCE(shipped_at, CASE WHEN v_new IN ('shipped','delivered') THEN now() END),
        delivered_at = COALESCE(delivered_at, CASE WHEN v_new = 'delivered' THEN now() END)
    WHERE id = v_order_id AND seller_id = auth.uid();
  INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, prev_status, new_status, carrier, suggested_status, ai_confidence, ai_metadata)
    VALUES (v_order_id, auth.uid(), _code, _kind, 'matched', v_prev, v_new, _carrier, _suggested_status, _confidence, _metadata);
  order_id := v_order_id; prev_status := v_prev; new_status := v_new; result := 'matched';
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_stream_moderators(_stream_id uuid)
 RETURNS TABLE(mod_user_id uuid, mod_username text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.mod_user_id, m.mod_username
  FROM public.stream_moderators m
  JOIN public.live_streams s ON s.id = m.stream_id
  WHERE m.stream_id = _stream_id
    AND m.grant_source IS DISTINCT FROM 'revoked'
    AND auth.uid() IS NOT NULL
    AND (
      s.is_private IS NOT TRUE
      OR s.seller_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.stream_moderators mm WHERE mm.stream_id = _stream_id AND mm.mod_user_id = auth.uid() AND mm.grant_source IS DISTINCT FROM 'revoked')
      OR public.is_staff_viewer()
    )
  LIMIT 200
$function$;

CREATE OR REPLACE FUNCTION public.can_view_stream_presence(_stream_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = _stream_id AND s.seller_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.live_stream_presence p WHERE p.stream_id = _stream_id AND p.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.stream_moderators m JOIN public.live_streams s ON s.id = _stream_id
               WHERE m.mod_user_id = auth.uid() AND m.grant_source IS DISTINCT FROM 'revoked'
                 AND (m.stream_id = _stream_id OR m.host_id = s.seller_id))
  )
$function$;

DROP POLICY IF EXISTS "Bans viewable by involved users" ON public.stream_user_bans;
CREATE POLICY "Bans viewable by involved users" ON public.stream_user_bans FOR SELECT TO authenticated
USING ((banned_user_id = auth.uid()) OR (banned_by = auth.uid())
  OR EXISTS (SELECT 1 FROM public.stream_moderators m WHERE m.stream_id = stream_user_bans.stream_id
       AND m.grant_source IS DISTINCT FROM 'revoked' AND (m.host_id = auth.uid() OR m.mod_user_id = auth.uid()))
  OR EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id = stream_user_bans.stream_id AND s.seller_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.bazaar_store_role_in(_store uuid, _uid uuid, _roles text[])
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT (auth.uid() IS NULL OR auth.role() = 'service_role' OR (_uid = auth.uid() AND public.security_actor_active()))
     AND (EXISTS (SELECT 1 FROM public.bazaar_stores s WHERE s.id = _store AND s.owner_id = _uid)
       OR EXISTS (SELECT 1 FROM public.bazaar_store_members m WHERE m.store_id = _store AND m.user_id = _uid AND m.role = ANY(_roles)))
$function$;

ALTER TABLE public.break_slots ADD COLUMN IF NOT EXISTS held_until timestamptz, ADD COLUMN IF NOT EXISTS released_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS break_slots_active_stream_slot_uniq ON public.break_slots(stream_id, slot_number)
  WHERE slot_number IS NOT NULL AND released_at IS NULL;
DROP INDEX IF EXISTS public.security_break_stream_slot_unique;
DROP INDEX IF EXISTS public.break_slots_stream_number_uniq;

CREATE OR REPLACE FUNCTION public.break_slots_settle_on_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN RETURN NEW; END IF;
  IF NEW.payment_status = 'paid' THEN
    UPDATE public.break_slots SET held_until = NULL WHERE order_id = NEW.id AND released_at IS NULL;
    IF NOT FOUND AND EXISTS (SELECT 1 FROM public.break_slots WHERE order_id = NEW.id) THEN
      INSERT INTO public.financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
      VALUES ('critical','break_paid_after_hold_released', NEW.id, round(NEW.amount*100)::bigint,
        jsonb_build_object('note','Break order paid after its spots were released; refund or reassign manually'));
    END IF;
  ELSIF NEW.payment_status IN ('failed','cancelled','payment_failed') THEN
    UPDATE public.break_slots SET released_at = now() WHERE order_id = NEW.id AND released_at IS NULL;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.break_slots_settle_on_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS break_slots_settle_on_payment ON public.orders;
CREATE TRIGGER break_slots_settle_on_payment AFTER UPDATE OF payment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.break_slots_settle_on_payment();

CREATE OR REPLACE FUNCTION public.claim_break_slots(_stream_id uuid, _slot_numbers integer[])
 RETURNS TABLE(order_id uuid, claimed_count integer, total_amount numeric)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _buyer uuid := auth.uid();
  _seller uuid; _stream_title text; _slot_count integer; _price numeric; _prefix text; _characters jsonb; _item_image text;
  _username text; _full_name text; _address text; _city text; _state text; _zip text; _country text;
  _nums integer[]; _labels text[]; _order_id uuid;
BEGIN
  IF NOT public.security_actor_active() THEN
    RAISE EXCEPTION 'You must be signed in to claim a character';
  END IF;
  SELECT ls.seller_id, ls.title, ls.break_slot_count, COALESCE(ls.break_slot_price, 10), ls.break_slot_prefix, ls.break_characters,
         COALESCE(ls.item_image_url, ls.thumbnail_url)
    INTO _seller, _stream_title, _slot_count, _price, _prefix, _characters, _item_image
  FROM public.live_streams ls
  WHERE ls.id = _stream_id AND ls.break_mode = 'open'
    AND ls.status = 'live' AND COALESCE(ls.mode,'') <> 'flex' AND COALESCE(ls.stream_type,'') <> 'flex'
  FOR UPDATE;
  IF _seller IS NULL THEN RAISE EXCEPTION 'This break is not open'; END IF;
  IF _seller = _buyer THEN RAISE EXCEPTION 'Host cannot claim their own break slots'; END IF;
  IF _price IS NULL OR _price < 0 THEN RAISE EXCEPTION 'Invalid break price'; END IF;
  IF _slot_numbers IS NULL OR cardinality(_slot_numbers) NOT BETWEEN 1 AND 10
    OR EXISTS(SELECT 1 FROM unnest(_slot_numbers) n WHERE n IS NULL OR n NOT BETWEEN 1 AND _slot_count)
    OR (SELECT count(DISTINCT n) FROM unnest(_slot_numbers) n) <> cardinality(_slot_numbers) THEN
    RAISE EXCEPTION 'Invalid slot selection';
  END IF;
  SELECT array_agg(DISTINCT n ORDER BY n) INTO _nums
  FROM unnest(COALESCE(_slot_numbers, ARRAY[]::integer[])) AS n
  WHERE n BETWEEN 1 AND COALESCE(_slot_count, 0);
  IF _nums IS NULL OR array_length(_nums, 1) IS NULL THEN RAISE EXCEPTION 'Choose at least one available character'; END IF;
  IF array_length(_nums, 1) > 10 THEN RAISE EXCEPTION 'Claim up to 10 characters at a time'; END IF;

  UPDATE public.orders o SET payment_status = 'cancelled'
    WHERE o.payment_status = 'awaiting_payment' AND o.id IN (
      SELECT bs.order_id FROM public.break_slots bs
      WHERE bs.stream_id = _stream_id AND bs.released_at IS NULL AND bs.held_until IS NOT NULL AND bs.held_until < now());
  UPDATE public.break_slots bs SET released_at = now()
    WHERE bs.stream_id = _stream_id AND bs.released_at IS NULL AND bs.held_until IS NOT NULL AND bs.held_until < now()
      AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = bs.order_id AND o.payment_status = 'paid');
  IF EXISTS (SELECT 1 FROM public.break_slots bs JOIN public.orders o ON o.id = bs.order_id
    WHERE bs.stream_id = _stream_id AND bs.buyer_id = _buyer AND bs.released_at IS NULL AND bs.held_until > now()
      AND o.payment_status = 'awaiting_payment') THEN
    RAISE EXCEPTION 'Finish paying for your current break spots before claiming more';
  END IF;
  IF EXISTS (SELECT 1 FROM public.break_slots bs WHERE bs.stream_id = _stream_id AND bs.slot_number = ANY(_nums) AND bs.released_at IS NULL) THEN
    RAISE EXCEPTION 'One of those characters was just claimed';
  END IF;

  SELECT COALESCE(p.username, 'buyer'), COALESCE(p.full_name, p.username, 'Buyer'), COALESCE(p.address_line1, ''),
         COALESCE(p.address_city, ''), COALESCE(p.address_state, ''), COALESCE(p.address_zip, ''), COALESCE(p.address_country, 'US')
    INTO _username, _full_name, _address, _city, _state, _zip, _country
  FROM public.profiles p WHERE p.id = _buyer;

  SELECT array_agg(COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text) ORDER BY n)
    INTO _labels FROM unnest(_nums) AS n;

  INSERT INTO public.orders (
    buyer_id, seller_id, title, description, amount, item_image_url, stream_id, status, payment_status, paid_at,
    ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country
  ) VALUES (
    _buyer, _seller,
    'Mystery Break — ' || array_length(_nums, 1)::text || ' character' || CASE WHEN array_length(_nums, 1) = 1 THEN '' ELSE 's' END,
    'Mystery Break in ' || COALESCE(_stream_title, 'live stream') || ': ' || array_to_string(_labels, ', '),
    _price * array_length(_nums, 1), _item_image, _stream_id, 'pending',
    CASE WHEN _price * array_length(_nums,1)>0 THEN 'awaiting_payment' ELSE 'paid' END,
    CASE WHEN _price * array_length(_nums,1)>0 THEN NULL ELSE now() END,
    _full_name, _address, _city, _state, _zip, _country
  ) RETURNING id INTO _order_id;

  INSERT INTO public.break_slots (
    stream_id, buyer_id, buyer_username, amount, slot_number, character_label, team_label, assigned_at, order_id, held_until
  )
  SELECT _stream_id, _buyer, _username, _price, n,
         COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text),
         COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text),
         now(), _order_id,
         CASE WHEN _price > 0 THEN now() + interval '15 minutes' END
  FROM unnest(_nums) AS n;

  IF (SELECT count(*) FROM public.break_slots b WHERE b.order_id=_order_id AND b.released_at IS NULL) <> cardinality(_nums)
    OR (SELECT sum(b.amount) FROM public.break_slots b WHERE b.order_id=_order_id AND b.released_at IS NULL) IS DISTINCT FROM _price*cardinality(_nums) THEN
    RAISE EXCEPTION 'Break entitlement reconciliation failed';
  END IF;
  order_id := _order_id;
  claimed_count := array_length(_nums, 1);
  total_amount := _price * claimed_count;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_live_stream_safety(_stream_id uuid DEFAULT NULL::uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _changed integer := 0;
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NOT NULL AND auth.role() <> 'service_role'
     AND NOT (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner') OR public.has_role(_uid,'moderator')) THEN
    IF _stream_id IS NULL THEN RETURN 0; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = _stream_id AND ls.seller_id = _uid)
       AND NOT EXISTS (SELECT 1 FROM public.stream_moderators sm WHERE sm.stream_id = _stream_id AND sm.mod_user_id = _uid AND sm.grant_source IS DISTINCT FROM 'revoked') THEN
      RETURN 0;
    END IF;
  END IF;
  WITH candidates AS (
    SELECT ls.id,
      COALESCE(c.inactive_warning_minutes, 45) AS warn_min,
      COALESCE(c.inactive_auto_end_minutes, 75) AS end_min,
      COALESCE(c.flex_soft_limit_minutes, 180) AS flex_min
    FROM public.live_streams ls
    LEFT JOIN public.creator_stream_tiers c ON c.tier = ls.creator_tier
    WHERE ls.status = 'live' AND (_stream_id IS NULL OR ls.id = _stream_id)
  ), warned AS (
    UPDATE public.live_streams ls
    SET inactivity_warning_at = now(),
        inactivity_auto_end_after = now() + make_interval(mins => c.end_min - c.warn_min)
    FROM candidates c
    WHERE ls.id = c.id AND ls.inactivity_warning_at IS NULL
      AND ls.last_activity_at < now() - make_interval(mins => c.warn_min)
    RETURNING ls.id
  ), flex_reminded AS (
    UPDATE public.live_streams ls
    SET stream_soft_reminder_at = now()
    FROM candidates c
    WHERE ls.id = c.id AND ls.stream_type = 'show_off' AND ls.started_at IS NOT NULL
      AND COALESCE(ls.flex_extended_until, ls.started_at) < now()
      AND ls.started_at < now() - make_interval(mins => c.flex_min)
      AND (ls.stream_soft_reminder_at IS NULL OR ls.stream_soft_reminder_at < now() - interval '30 minutes')
    RETURNING ls.id
  ), ended AS (
    UPDATE public.live_streams ls
    SET status = 'ended', is_active = false, ended_at = now(),
        auto_end_reason = 'extended_inactivity', pause_until = NULL, ko_active = false
    FROM candidates c
    WHERE ls.id = c.id
      AND ls.last_activity_at < now() - make_interval(mins => c.end_min)
      AND (ls.inactivity_auto_end_after IS NULL OR ls.inactivity_auto_end_after <= now())
    RETURNING ls.id
  )
  SELECT (SELECT count(*) FROM warned) + (SELECT count(*) FROM flex_reminded) + (SELECT count(*) FROM ended)
  INTO _changed;
  RETURN COALESCE(_changed, 0);
END;
$function$;