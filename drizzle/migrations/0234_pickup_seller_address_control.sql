CREATE TABLE public.order_pickup_address_access (
  appointment_id uuid PRIMARY KEY REFERENCES public.order_pickup_appointments(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('automatic','released','disabled')),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_pickup_address_access_order_idx ON public.order_pickup_address_access(order_id);
REVOKE ALL ON public.order_pickup_address_access FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_address_access TO service_role;
ALTER TABLE public.order_pickup_address_access ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.order_pickup_address_access IS 'Seller choice for the meeting address of one confirmed appointment. Server-only: no member policy on purpose.';

ALTER TABLE public.order_pickup_events DROP CONSTRAINT order_pickup_events_kind_check;
ALTER TABLE public.order_pickup_events ADD CONSTRAINT order_pickup_events_kind_check CHECK (kind = ANY (ARRAY['liveness','arrival','arrival_refused','departure','address_view','coordination','accepted','code_issued','rejected','unsafe','completed','extension','address_released','address_disabled','address_automatic','address_reset']));

-- The seller's control. Refusals raise member-readable messages; repeating the same choice records nothing twice.
CREATE OR REPLACE FUNCTION public.pickup_address_access_set(_order_id uuid, _user uuid, _mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; a public.order_pickup_appointments%ROWTYPE; _old text; _body text;
BEGIN
  IF _mode IS NULL OR _mode NOT IN ('automatic','released','disabled') THEN RAISE EXCEPTION 'unknown address choice'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  IF _user <> o.seller_id THEN RAISE EXCEPTION 'only the seller controls the meeting address'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_pickup_handoffs WHERE order_id=_order_id AND picked_up_at IS NOT NULL) THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  IF d.hold_reason IS NOT NULL OR o.payment_status<>'paid' OR COALESCE(o.refunded_amount,0)>0 OR o.status IN ('cancelled','refunded') OR EXISTS(SELECT 1 FROM public.disputes WHERE order_id=_order_id AND closed_at IS NULL) THEN RAISE EXCEPTION 'pickup is paused for review'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed' FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'agree on an appointment first'; END IF;
  IF _mode = 'released' THEN
    IF NOT public.pickup_identity_valid(o.buyer_id) THEN RAISE EXCEPTION 'the buyer needs a completed ID check first'; END IF;
    IF NOT public.pickup_live_checked(a.id, o.buyer_id) THEN RAISE EXCEPTION 'the buyer must finish the safety selfie for this appointment first'; END IF;
  END IF;
  SELECT mode INTO _old FROM public.order_pickup_address_access WHERE appointment_id = a.id;
  IF COALESCE(_old,'automatic') = _mode THEN RETURN jsonb_build_object('ok', true, 'mode', _mode, 'changed', false); END IF;
  INSERT INTO public.order_pickup_address_access(appointment_id, order_id, mode, changed_by) VALUES (a.id, _order_id, _mode, _user)
  ON CONFLICT (appointment_id) DO UPDATE SET mode = EXCLUDED.mode, changed_by = EXCLUDED.changed_by, changed_at = now();
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details)
  VALUES (_order_id, a.id, _user, 'address_' || _mode, jsonb_build_object('from', COALESCE(_old,'automatic'), 'to', _mode));
  -- The notice never carries the address itself.
  _body := CASE _mode
    WHEN 'released' THEN 'The seller enabled access to the meeting address for "' || COALESCE(o.title,'item') || '". Open your pickup to view it.'
    WHEN 'disabled' THEN 'The seller turned off access to the meeting address for "' || COALESCE(o.title,'item') || '". Open your pickup for details.'
    ELSE 'The seller turned automatic address release back on for "' || COALESCE(o.title,'item') || '". The address appears shortly before the appointment once both safety selfies are saved.' END;
  PERFORM public.pickup_notify(o.buyer_id, _body, public.pickup_order_link(_order_id, o.buyer_id));
  RETURN jsonb_build_object('ok', true, 'mode', _mode, 'changed', true);
END $function$;
REVOKE ALL ON FUNCTION public.pickup_address_access_set(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pickup_address_access_set(uuid,uuid,text) TO service_role;

-- The only reader of the exact address. Seller choice first, then the automatic rule.
CREATE OR REPLACE FUNCTION public.pickup_meeting_address(_order_id uuid, _user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _why text; _mode text; _opens timestamptz; _buyer_live boolean; _both_live boolean;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  _why := CASE
    WHEN d.order_id IS NULL OR d.cancelled_at IS NOT NULL THEN 'closed'
    WHEN h.picked_up_at IS NOT NULL THEN 'completed'
    WHEN d.hold_reason IS NOT NULL OR o.payment_status<>'paid' OR COALESCE(o.refunded_amount,0)>0 OR o.status IN ('cancelled','refunded') OR EXISTS(SELECT 1 FROM public.disputes WHERE order_id=_order_id AND closed_at IS NULL) THEN 'paused'
    WHEN a.id IS NULL THEN 'no_appointment'
    WHEN NOT (public.pickup_identity_valid(o.buyer_id) AND public.pickup_identity_valid(o.seller_id)) THEN 'identity_required'
  END;
  IF _why IS NOT NULL THEN RETURN jsonb_build_object('available', false, 'reason', _why); END IF;
  SELECT mode INTO _mode FROM public.order_pickup_address_access WHERE appointment_id = a.id;
  _mode := COALESCE(_mode, 'automatic');
  _opens := a.starts_at - make_interval(mins => COALESCE(s.address_release_minutes, 10));
  _buyer_live := public.pickup_live_checked(a.id, o.buyer_id);
  _both_live := _buyer_live AND public.pickup_live_checked(a.id, o.seller_id);
  _why := CASE
    -- The seller's decision to hide the address always wins for the buyer.
    WHEN _mode = 'disabled' AND _user = o.buyer_id THEN 'seller_disabled'
    WHEN _mode = 'released' THEN CASE WHEN _buyer_live THEN NULL ELSE 'liveness_required' END
    WHEN NOT _both_live THEN 'liveness_required'
    WHEN now() < _opens THEN 'too_early'
  END;
  IF _why IS NOT NULL THEN RETURN jsonb_build_object('available', false, 'reason', _why, 'opens_at', CASE WHEN _why = 'too_early' THEN _opens END); END IF;
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind) VALUES (_order_id, a.id, _user, 'address_view');
  RETURN jsonb_build_object('available', true, 'address', a.address, 'latitude', a.latitude, 'longitude', a.longitude, 'starts_at', a.starts_at);
END $function$;
REVOKE ALL ON FUNCTION public.pickup_meeting_address(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pickup_meeting_address(uuid,uuid) TO service_role;

-- A seller choice belongs to one confirmed appointment: rescheduling, postponing, completing or cancelling clears it.
CREATE OR REPLACE FUNCTION public.pickup_address_access_reset_appointment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _old text;
BEGIN
  DELETE FROM public.order_pickup_address_access WHERE appointment_id = NEW.id RETURNING mode INTO _old;
  IF _old IS NOT NULL THEN
    INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details)
    VALUES (NEW.order_id, NEW.id, NULL, 'address_reset', jsonb_build_object('from', _old, 'because', NEW.status));
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER order_pickup_appointments_address_reset AFTER UPDATE OF status ON public.order_pickup_appointments
FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status <> 'confirmed') EXECUTE FUNCTION public.pickup_address_access_reset_appointment();

CREATE OR REPLACE FUNCTION public.pickup_address_access_reset_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  WITH gone AS (DELETE FROM public.order_pickup_address_access WHERE order_id = NEW.order_id RETURNING appointment_id, mode)
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details)
  SELECT NEW.order_id, appointment_id, NULL, 'address_reset', jsonb_build_object('from', mode, 'because', 'cancelled') FROM gone;
  RETURN NEW;
END $function$;
CREATE TRIGGER order_pickup_details_address_reset AFTER UPDATE OF cancelled_at ON public.order_pickup_details
FOR EACH ROW WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION public.pickup_address_access_reset_order();
REVOKE ALL ON FUNCTION public.pickup_address_access_reset_appointment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pickup_address_access_reset_order() FROM PUBLIC, anon, authenticated;