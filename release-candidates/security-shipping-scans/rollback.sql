CREATE OR REPLACE FUNCTION public.apply_ai_shipment_scan(_code text, _kind text DEFAULT 'photo'::text, _suggested_status text DEFAULT 'ready_for_dropoff'::text, _carrier text DEFAULT NULL::text, _confidence numeric DEFAULT NULL::numeric, _metadata jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(order_id uuid, prev_status text, new_status text, result text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
$function$
;
CREATE OR REPLACE FUNCTION public.register_shipping_scan(_code text, _kind text DEFAULT 'tracking'::text)
 RETURNS TABLE(order_id uuid, prev_status text, new_status text, result text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid; v_seller uuid; v_prev text; v_new text; v_result text;
BEGIN
  -- Try match: exact tracking number
  SELECT o.id, o.seller_id, o.prep_status
    INTO v_order_id, v_seller, v_prev
    FROM public.orders o
    WHERE o.tracking_number = _code
    ORDER BY o.created_at DESC LIMIT 1;

  -- Fallback: by order short id (first 8 chars)
  IF v_order_id IS NULL AND length(_code) >= 8 THEN
    SELECT o.id, o.seller_id, o.prep_status
      INTO v_order_id, v_seller, v_prev
      FROM public.orders o
      WHERE substr(o.id::text,1,8) = lower(substr(_code,1,8))
        AND o.seller_id = auth.uid()
      LIMIT 1;
  END IF;

  IF v_order_id IS NULL THEN
    INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result)
      VALUES (NULL, auth.uid(), _code, _kind, 'unmatched');
    order_id := NULL; prev_status := NULL; new_status := NULL; result := 'unmatched';
    RETURN NEXT; RETURN;
  END IF;

  IF v_seller <> auth.uid() THEN
    INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result)
      VALUES (v_order_id, auth.uid(), _code, _kind, 'mismatch');
    order_id := v_order_id; prev_status := v_prev; new_status := v_prev; result := 'mismatch';
    RETURN NEXT; RETURN;
  END IF;

  -- advance status
  v_new := CASE
    WHEN v_prev IN ('shipped','delivered') THEN v_prev
    WHEN v_prev = 'ready_for_dropoff' THEN 'ready_for_dropoff'
    ELSE 'ready_for_dropoff'
  END;

  UPDATE public.orders
    SET prep_status = v_new,
        ready_at = COALESCE(ready_at, now()),
        packed_at = COALESCE(packed_at, now()),
        dropoff_scanned_at = COALESCE(dropoff_scanned_at, now())
    WHERE id = v_order_id;

  v_result := 'matched';
  INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, prev_status, new_status)
    VALUES (v_order_id, auth.uid(), _code, _kind, v_result, v_prev, v_new);

  order_id := v_order_id; prev_status := v_prev; new_status := v_new; result := v_result;
  RETURN NEXT;
END;
$function$
;
