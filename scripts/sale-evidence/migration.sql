-- Live Sale Visual Evidence. Additive only: no existing table, row, fee, payout or payment rule is changed.
-- Evidence tables are service-only (no browser grants); every read goes through an authorizing server path.

CREATE TABLE public.live_capture_settings (
  seller_id uuid PRIMARY KEY,
  capture_phrase text NOT NULL DEFAULT 'capture photo',
  voice_capture_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_capture_phrase_shape CHECK (capture_phrase ~ '^[a-z0-9]+( [a-z0-9]+){0,4}$' AND length(capture_phrase) BETWEEN 4 AND 40)
);
GRANT SELECT, INSERT, UPDATE ON public.live_capture_settings TO authenticated;
GRANT ALL ON public.live_capture_settings TO service_role;
ALTER TABLE public.live_capture_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Sellers read own capture settings" ON public.live_capture_settings FOR SELECT TO authenticated USING (auth.uid() = seller_id);
CREATE POLICY "Sellers add own capture settings" ON public.live_capture_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "Sellers change own capture settings" ON public.live_capture_settings FOR UPDATE TO authenticated USING (auth.uid() = seller_id) WITH CHECK (auth.uid() = seller_id);

CREATE TABLE public.live_sale_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  buyer_id uuid NOT NULL,
  stream_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo','video')),
  capture_source text NOT NULL CHECK (capture_source IN ('manual_f8','manual_voice','manual_touch','auto_backup','auto_clip')),
  status text NOT NULL CHECK (status IN ('stored','verified','failed','deleting','deleted')),
  object_path text UNIQUE,
  content_type text,
  byte_size integer,
  sha256 text,
  duration_ms integer,
  quality_flags text[] NOT NULL DEFAULT '{}',
  captured_at timestamptz,
  verified_at timestamptz,
  failure_reason text,
  deleted_at timestamptz,
  deletion_mode text CHECK (deletion_mode IN ('retention','approved_request')),
  deletion_request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_sale_evidence_kind_source CHECK ((kind = 'video') = (capture_source = 'auto_clip'))
);
CREATE INDEX live_sale_evidence_order_idx ON public.live_sale_evidence (order_id);
CREATE INDEX live_sale_evidence_seller_idx ON public.live_sale_evidence (seller_id, created_at DESC);
CREATE INDEX live_sale_evidence_stream_idx ON public.live_sale_evidence (stream_id);
-- The same bytes can never be attached twice, so one item's picture cannot stand in for another's.
CREATE UNIQUE INDEX live_sale_evidence_bytes_once ON public.live_sale_evidence (sha256) WHERE status <> 'failed';
GRANT ALL ON public.live_sale_evidence TO service_role;
ALTER TABLE public.live_sale_evidence ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.live_sale_evidence_orders (
  order_id uuid PRIMARY KEY,
  seller_id uuid NOT NULL,
  buyer_id uuid NOT NULL,
  stream_id uuid NOT NULL,
  photo_status text NOT NULL DEFAULT 'pending' CHECK (photo_status IN ('pending','verified','missing')),
  video_status text NOT NULL DEFAULT 'pending' CHECK (video_status IN ('pending','verified','failed','missing','deleted')),
  photo_failure text,
  video_failure text,
  staff_notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX live_sale_evidence_orders_seller_idx ON public.live_sale_evidence_orders (seller_id);
CREATE INDEX live_sale_evidence_orders_missing_idx ON public.live_sale_evidence_orders (photo_status, video_status);
GRANT ALL ON public.live_sale_evidence_orders TO service_role;
ALTER TABLE public.live_sale_evidence_orders ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.live_sale_evidence_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  hold_type text NOT NULL CHECK (hold_type IN ('legal_hold','preservation_request')),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 10),
  placed_by uuid NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(),
  released_by uuid,
  released_at timestamptz,
  release_note text
);
CREATE INDEX live_sale_evidence_holds_order_idx ON public.live_sale_evidence_holds (order_id);
GRANT ALL ON public.live_sale_evidence_holds TO service_role;
ALTER TABLE public.live_sale_evidence_holds ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.live_sale_video_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  evidence_id uuid NOT NULL REFERENCES public.live_sale_evidence(id),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  justification text NOT NULL CHECK (length(btrim(justification)) >= 20),
  case_references jsonb NOT NULL,
  first_approver uuid,
  first_approved_at timestamptz,
  first_justification text,
  second_approver uuid,
  second_approved_at timestamptz,
  second_justification text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','executed','cancelled_new_case')),
  closed_by uuid,
  closed_at timestamptz,
  closing_note text,
  CONSTRAINT deletion_three_people CHECK (
    first_approver IS DISTINCT FROM requested_by AND second_approver IS DISTINCT FROM requested_by
    AND (first_approver IS NULL OR second_approver IS NULL OR first_approver <> second_approver)),
  CONSTRAINT deletion_approved_needs_two CHECK (status NOT IN ('approved','executed') OR (first_approver IS NOT NULL AND second_approver IS NOT NULL))
);
CREATE INDEX live_sale_video_deletion_requests_order_idx ON public.live_sale_video_deletion_requests (order_id);
CREATE UNIQUE INDEX live_sale_video_deletion_one_open ON public.live_sale_video_deletion_requests (evidence_id) WHERE status IN ('pending','approved');
GRANT ALL ON public.live_sale_video_deletion_requests TO service_role;
ALTER TABLE public.live_sale_video_deletion_requests ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.live_sale_evidence_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid,
  evidence_id uuid,
  actor_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX live_sale_evidence_audit_order_idx ON public.live_sale_evidence_audit (order_id, created_at);
GRANT SELECT, INSERT ON public.live_sale_evidence_audit TO service_role;
ALTER TABLE public.live_sale_evidence_audit ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.live_evidence_audit_is_permanent() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'evidence audit entries are permanent'; END $$;
CREATE TRIGGER live_sale_evidence_audit_permanent BEFORE UPDATE OR DELETE OR TRUNCATE ON public.live_sale_evidence_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.live_evidence_audit_is_permanent();

-- Missing-evidence sweep stays off until an owner sets the start time at launch.
CREATE TABLE public.live_sale_evidence_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  missing_sweep_from timestamptz
);
INSERT INTO public.live_sale_evidence_config (id) VALUES (true);
GRANT ALL ON public.live_sale_evidence_config TO service_role;
ALTER TABLE public.live_sale_evidence_config ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.live_evidence_is_approver(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user AND role IN ('owner','admin'))
$$;

-- Every report, dispute, chargeback, insurance claim or hold the order has EVER had, closed or not.
CREATE FUNCTION public.live_evidence_cases(_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('type', c.type, 'id', c.id, 'status', c.status, 'open', c.open) ORDER BY c.type, c.id), '[]'::jsonb) FROM (
    SELECT CASE WHEN d.stripe_dispute_id IS NOT NULL THEN 'chargeback' ELSE 'dispute' END AS type, d.id, COALESCE(d.lifecycle_status::text, d.status) AS status,
           NOT (d.closed_at IS NOT NULL OR d.lifecycle_status::text = 'closed') AS open
      FROM public.disputes d WHERE d.order_id = _order_id
    UNION ALL
    SELECT 'report', r.id, r.status::text, r.status::text NOT IN ('resolved','dismissed')
      FROM public.moderation_reports r WHERE r.subject_type::text = 'order' AND r.subject_ref_id = _order_id
    UNION ALL
    SELECT 'insurance_claim', i.id, i.status::text, i.status::text NOT IN ('denied','paid')
      FROM public.insurance_claims i WHERE i.order_id = _order_id
    UNION ALL
    SELECT h.hold_type, h.id, CASE WHEN h.released_at IS NULL THEN 'active' ELSE 'released' END, h.released_at IS NULL
      FROM public.live_sale_evidence_holds h WHERE h.order_id = _order_id
  ) c
$$;

-- Countdown starts only at carrier-confirmed delivery or the buyer's own confirmed receipt.
CREATE FUNCTION public.live_evidence_delivery_confirmed_at(_order_id uuid) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT LEAST(o.carrier_delivered_at, o.buyer_received_at) FROM public.orders o WHERE o.id = _order_id
$$;

CREATE FUNCTION public.live_evidence_refresh_summary(_order_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _o record; _photo boolean; _video text;
BEGIN
  SELECT id, seller_id, buyer_id, stream_id INTO _o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _o.stream_id IS NULL THEN RETURN; END IF;
  SELECT EXISTS (SELECT 1 FROM public.live_sale_evidence WHERE order_id = _order_id AND kind = 'photo' AND status = 'verified') INTO _photo;
  SELECT status INTO _video FROM public.live_sale_evidence WHERE order_id = _order_id AND kind = 'video' AND status IN ('verified','deleted','deleting')
    ORDER BY (status = 'verified') DESC LIMIT 1;
  INSERT INTO public.live_sale_evidence_orders (order_id, seller_id, buyer_id, stream_id) VALUES (_order_id, _o.seller_id, _o.buyer_id, _o.stream_id)
    ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.live_sale_evidence_orders SET
    photo_status = CASE WHEN _photo THEN 'verified' ELSE photo_status END,
    photo_failure = CASE WHEN _photo THEN NULL ELSE photo_failure END,
    video_status = CASE WHEN _video = 'verified' THEN 'verified' WHEN _video = 'deleted' THEN 'deleted' ELSE video_status END,
    video_failure = CASE WHEN _video IN ('verified','deleted') THEN NULL ELSE video_failure END,
    updated_at = now()
  WHERE order_id = _order_id;
END $$;

-- Called only by the server after it stored the bytes and read them back.
CREATE FUNCTION public.live_evidence_record(
  _order_id uuid, _seller uuid, _kind text, _source text, _path text, _content_type text, _bytes integer, _sha256 text,
  _captured_at timestamptz, _duration_ms integer, _flags text[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _o record; _dup record; _id uuid; _count int; _status text;
BEGIN
  SELECT id, seller_id, buyer_id, stream_id, created_at INTO _o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'order_not_found'); END IF;
  IF _o.seller_id <> _seller THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_order_seller'); END IF;
  IF _o.stream_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_live_sale'); END IF;
  IF _path IS NULL OR _path NOT LIKE _seller::text || '/' || _order_id::text || '/%' THEN RETURN jsonb_build_object('ok', false, 'reason', 'path_mismatch'); END IF;
  IF _sha256 IS NULL OR _sha256 !~ '^[0-9a-f]{64}$' OR COALESCE(_bytes, 0) <= 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'unverified_bytes'); END IF;
  IF now() > _o.created_at + interval '30 minutes' THEN RETURN jsonb_build_object('ok', false, 'reason', 'capture_window_closed'); END IF;
  IF _captured_at IS NULL OR _captured_at < _o.created_at - interval '15 minutes' OR _captured_at > _o.created_at + interval '10 minutes' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'captured_outside_sale');
  END IF;
  SELECT id, order_id, status INTO _dup FROM public.live_sale_evidence WHERE sha256 = _sha256 AND status <> 'failed';
  IF FOUND THEN
    IF _dup.order_id = _order_id THEN RETURN jsonb_build_object('ok', true, 'id', _dup.id, 'status', _dup.status, 'duplicate', true); END IF;
    INSERT INTO public.live_sale_evidence_audit (order_id, actor_id, action, details) VALUES (_order_id, _seller, 'reuse_refused', jsonb_build_object('kind', _kind, 'other_order', _dup.order_id));
    RETURN jsonb_build_object('ok', false, 'reason', 'evidence_reused');
  END IF;
  SELECT count(*) INTO _count FROM public.live_sale_evidence WHERE order_id = _order_id AND kind = _kind AND status <> 'failed';
  IF (_kind = 'video' AND _count >= 1) OR (_kind = 'photo' AND _count >= 4) THEN RETURN jsonb_build_object('ok', false, 'reason', 'limit_reached'); END IF;
  -- A photo is complete once stored and read back; a video still needs the playback check.
  _status := CASE WHEN _kind = 'photo' THEN 'verified' ELSE 'stored' END;
  INSERT INTO public.live_sale_evidence (order_id, seller_id, buyer_id, stream_id, kind, capture_source, status, object_path, content_type, byte_size, sha256, duration_ms, quality_flags, captured_at, verified_at)
    VALUES (_order_id, _seller, _o.buyer_id, _o.stream_id, _kind, _source, _status, _path, _content_type, _bytes, _sha256, _duration_ms, COALESCE(_flags, '{}'), _captured_at,
            CASE WHEN _kind = 'photo' THEN now() END)
    RETURNING id INTO _id;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details)
    VALUES (_order_id, _id, _seller, _kind || '_' || _status, jsonb_build_object('source', _source, 'bytes', _bytes, 'sha256', _sha256));
  PERFORM public.live_evidence_refresh_summary(_order_id);
  RETURN jsonb_build_object('ok', true, 'id', _id, 'status', _status);
END $$;

-- The stored video played back in the seller's browser and the bytes it played match what is stored.
CREATE FUNCTION public.live_evidence_confirm_playback(_evidence_id uuid, _seller uuid, _sha256 text, _flags text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record;
BEGIN
  SELECT * INTO _e FROM public.live_sale_evidence WHERE id = _evidence_id FOR UPDATE;
  IF NOT FOUND OR _e.seller_id <> _seller OR _e.kind <> 'video' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _e.status = 'verified' THEN RETURN jsonb_build_object('ok', true, 'status', 'verified'); END IF;
  IF _e.status <> 'stored' THEN RETURN jsonb_build_object('ok', false, 'reason', 'wrong_state'); END IF;
  IF _e.sha256 IS DISTINCT FROM _sha256 THEN RETURN jsonb_build_object('ok', false, 'reason', 'bytes_differ'); END IF;
  UPDATE public.live_sale_evidence SET status = 'verified', verified_at = now(),
    quality_flags = (SELECT COALESCE(array_agg(DISTINCT f), '{}') FROM unnest(quality_flags || COALESCE(_flags, '{}')) f) WHERE id = _evidence_id;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details) VALUES (_e.order_id, _evidence_id, _seller, 'video_verified', jsonb_build_object('flags', _flags));
  PERFORM public.live_evidence_refresh_summary(_e.order_id);
  RETURN jsonb_build_object('ok', true, 'status', 'verified');
END $$;

-- A capture that failed. Never blocks the sale; _final marks the evidence as missing for staff.
CREATE FUNCTION public.live_evidence_fail(_order_id uuid, _seller uuid, _kind text, _source text, _reason text, _final boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _o record;
BEGIN
  SELECT id, seller_id, buyer_id, stream_id INTO _o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _o.seller_id <> _seller OR _o.stream_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_order_seller'); END IF;
  IF (SELECT count(*) FROM public.live_sale_evidence WHERE order_id = _order_id AND status = 'failed') < 12 THEN
    INSERT INTO public.live_sale_evidence (order_id, seller_id, buyer_id, stream_id, kind, capture_source, status, failure_reason)
      VALUES (_order_id, _seller, _o.buyer_id, _o.stream_id, _kind, _source, 'failed', left(_reason, 200));
  END IF;
  PERFORM public.live_evidence_refresh_summary(_order_id);
  IF _final THEN
    UPDATE public.live_sale_evidence_orders SET
      photo_status = CASE WHEN _kind = 'photo' AND photo_status = 'pending' THEN 'missing' ELSE photo_status END,
      photo_failure = CASE WHEN _kind = 'photo' AND photo_status = 'pending' THEN left(_reason, 200) ELSE photo_failure END,
      video_status = CASE WHEN _kind = 'video' AND video_status = 'pending' THEN 'failed' ELSE video_status END,
      video_failure = CASE WHEN _kind = 'video' AND video_status = 'pending' THEN left(_reason, 200) ELSE video_failure END,
      updated_at = now()
    WHERE order_id = _order_id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.live_evidence_viewer_role(_order_id uuid, _viewer uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _viewer IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = _order_id AND o.buyer_id = _viewer) THEN 'buyer'
    WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.id = _order_id AND o.seller_id = _viewer) THEN 'seller'
    WHEN public.is_staff_member(_viewer) THEN 'staff' END
$$;

-- Flags live sales that still have no photo 15 minutes after the sale and tells owners/admins once.
CREATE FUNCTION public.live_evidence_sweep_missing() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

CREATE FUNCTION public.live_evidence_retention_candidates(_limit integer) RETURNS TABLE (evidence_id uuid, mode text, request_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM (
    SELECT e.id, 'retention'::text, NULL::uuid FROM public.live_sale_evidence e
      WHERE e.kind = 'video' AND (e.status IN ('stored','verified') OR (e.status = 'deleting' AND e.deletion_mode = 'retention'))
        AND public.live_evidence_delivery_confirmed_at(e.order_id) <= now() - interval '5 days'
        AND public.live_evidence_cases(e.order_id) = '[]'::jsonb
    UNION ALL
    SELECT r.evidence_id, 'approved_request', r.id FROM public.live_sale_video_deletion_requests r WHERE r.status = 'approved'
  ) c LIMIT GREATEST(1, LEAST(_limit, 200))
$$;

-- The worker's own check, made again immediately before any bytes are removed.
CREATE FUNCTION public.live_evidence_claim_video_deletion(_evidence_id uuid, _mode text, _request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record; _r record; _cases jsonb; _delivered timestamptz; _reason text;
BEGIN
  SELECT * INTO _e FROM public.live_sale_evidence WHERE id = _evidence_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _e.kind <> 'video' THEN RETURN jsonb_build_object('ok', false, 'reason', 'only_video_can_be_deleted'); END IF;
  IF _e.status NOT IN ('stored','verified','deleting') THEN RETURN jsonb_build_object('ok', false, 'reason', 'wrong_state'); END IF;
  _cases := public.live_evidence_cases(_e.order_id);
  IF _mode = 'retention' THEN
    _delivered := public.live_evidence_delivery_confirmed_at(_e.order_id);
    IF _delivered IS NULL THEN _reason := 'delivery_not_confirmed';
    ELSIF _delivered > now() - interval '5 days' THEN _reason := 'retention_not_elapsed';
    ELSIF _cases <> '[]'::jsonb THEN _reason := 'case_history_requires_approval';
    END IF;
  ELSIF _mode = 'approved_request' THEN
    SELECT * INTO _r FROM public.live_sale_video_deletion_requests WHERE id = _request_id FOR UPDATE;
    IF NOT FOUND OR _r.evidence_id <> _evidence_id OR _r.status <> 'approved' THEN _reason := 'no_valid_approval';
    ELSIF _r.first_approver IS NULL OR _r.second_approver IS NULL OR _r.first_approver = _r.second_approver
       OR _r.requested_by IN (_r.first_approver, _r.second_approver) THEN _reason := 'approvals_not_independent';
    ELSIF NOT (public.live_evidence_is_approver(_r.first_approver) AND public.live_evidence_is_approver(_r.second_approver)) THEN _reason := 'approver_no_longer_authorized';
    ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(_cases) c WHERE (c->>'open')::boolean) THEN _reason := 'case_open';
    ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(_cases) c WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_r.case_references) k WHERE k->>'id' = c->>'id')) THEN _reason := 'new_case_since_approval';
    END IF;
    IF _reason IS NOT NULL AND _r.id IS NOT NULL AND _r.status = 'approved' THEN
      UPDATE public.live_sale_video_deletion_requests SET status = 'cancelled_new_case', closed_at = now(), closing_note = _reason WHERE id = _r.id;
    END IF;
  ELSE
    _reason := 'unknown_mode';
  END IF;
  IF _reason IS NOT NULL THEN
    IF _e.status = 'deleting' THEN UPDATE public.live_sale_evidence SET status = 'verified', deletion_mode = NULL, deletion_request_id = NULL WHERE id = _evidence_id; END IF;
    INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, action, details) VALUES (_e.order_id, _evidence_id, 'video_deletion_refused', jsonb_build_object('mode', _mode, 'reason', _reason, 'cases', _cases));
    RETURN jsonb_build_object('ok', false, 'reason', _reason);
  END IF;
  UPDATE public.live_sale_evidence SET status = 'deleting', deletion_mode = _mode, deletion_request_id = _request_id WHERE id = _evidence_id;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, action, details) VALUES (_e.order_id, _evidence_id, 'video_deletion_checked', jsonb_build_object('mode', _mode, 'request_id', _request_id, 'cases', _cases));
  RETURN jsonb_build_object('ok', true, 'path', _e.object_path);
END $$;

CREATE FUNCTION public.live_evidence_finish_video_deletion(_evidence_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record;
BEGIN
  SELECT * INTO _e FROM public.live_sale_evidence WHERE id = _evidence_id FOR UPDATE;
  IF NOT FOUND OR _e.kind <> 'video' OR _e.status <> 'deleting' THEN RETURN jsonb_build_object('ok', false, 'reason', 'wrong_state'); END IF;
  UPDATE public.live_sale_evidence SET status = 'deleted', deleted_at = now() WHERE id = _evidence_id;
  UPDATE public.live_sale_video_deletion_requests SET status = 'executed', closed_at = now() WHERE id = _e.deletion_request_id AND status = 'approved';
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, action, details) VALUES (_e.order_id, _evidence_id, 'video_deleted', jsonb_build_object('mode', _e.deletion_mode, 'request_id', _e.deletion_request_id));
  PERFORM public.live_evidence_refresh_summary(_e.order_id);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Staff actions: the acting person is always the signed-in caller, and must be an owner or admin.
CREATE FUNCTION public.live_evidence_place_hold(_order_id uuid, _type text, _reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  IF NOT public.live_evidence_is_approver(auth.uid()) THEN RAISE EXCEPTION 'owner or admin required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = _order_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  INSERT INTO public.live_sale_evidence_holds (order_id, hold_type, reason, placed_by) VALUES (_order_id, _type, _reason, auth.uid()) RETURNING id INTO _id;
  INSERT INTO public.live_sale_evidence_audit (order_id, actor_id, action, details) VALUES (_order_id, auth.uid(), 'hold_placed', jsonb_build_object('hold_id', _id, 'type', _type, 'reason', _reason));
  RETURN _id;
END $$;

CREATE FUNCTION public.live_evidence_release_hold(_hold_id uuid, _note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _h record;
BEGIN
  IF NOT public.live_evidence_is_approver(auth.uid()) THEN RAISE EXCEPTION 'owner or admin required'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'a written note is required'; END IF;
  UPDATE public.live_sale_evidence_holds SET released_by = auth.uid(), released_at = now(), release_note = _note WHERE id = _hold_id AND released_at IS NULL RETURNING * INTO _h;
  IF NOT FOUND THEN RAISE EXCEPTION 'hold not found or already released'; END IF;
  INSERT INTO public.live_sale_evidence_audit (order_id, actor_id, action, details) VALUES (_h.order_id, auth.uid(), 'hold_released', jsonb_build_object('hold_id', _hold_id, 'note', _note));
END $$;

CREATE FUNCTION public.live_evidence_request_video_deletion(_order_id uuid, _justification text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record; _cases jsonb; _id uuid;
BEGIN
  IF NOT public.live_evidence_is_approver(auth.uid()) THEN RAISE EXCEPTION 'owner or admin required'; END IF;
  IF length(btrim(COALESCE(_justification, ''))) < 20 THEN RAISE EXCEPTION 'a written justification is required'; END IF;
  SELECT * INTO _e FROM public.live_sale_evidence WHERE order_id = _order_id AND kind = 'video' AND status IN ('stored','verified') LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'no stored video for this order'; END IF;
  _cases := public.live_evidence_cases(_order_id);
  IF _cases = '[]'::jsonb THEN RAISE EXCEPTION 'no case history: this video follows the normal schedule'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_cases) c WHERE (c->>'open')::boolean) THEN RAISE EXCEPTION 'every case must be formally closed first'; END IF;
  INSERT INTO public.live_sale_video_deletion_requests (order_id, evidence_id, requested_by, justification, case_references)
    VALUES (_order_id, _e.id, auth.uid(), _justification, _cases) RETURNING id INTO _id;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details) VALUES (_order_id, _e.id, auth.uid(), 'deletion_requested', jsonb_build_object('request_id', _id, 'justification', _justification, 'cases', _cases));
  RETURN _id;
END $$;

CREATE FUNCTION public.live_evidence_approve_video_deletion(_request_id uuid, _justification text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r record; _cases jsonb; _me uuid := auth.uid(); _new text;
BEGIN
  IF NOT public.live_evidence_is_approver(_me) THEN RAISE EXCEPTION 'owner or admin required'; END IF;
  IF length(btrim(COALESCE(_justification, ''))) < 20 THEN RAISE EXCEPTION 'a written justification is required'; END IF;
  SELECT * INTO _r FROM public.live_sale_video_deletion_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR _r.status <> 'pending' THEN RAISE EXCEPTION 'request is not awaiting approval'; END IF;
  IF _r.requested_by = _me THEN RAISE EXCEPTION 'you cannot approve your own deletion request'; END IF;
  IF _r.first_approver = _me THEN RAISE EXCEPTION 'a second, different person must give the second approval'; END IF;
  _cases := public.live_evidence_cases(_r.order_id);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_cases) c WHERE (c->>'open')::boolean)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(_cases) c WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_r.case_references) k WHERE k->>'id' = c->>'id')) THEN
    UPDATE public.live_sale_video_deletion_requests SET status = 'cancelled_new_case', closed_at = now(), closing_note = 'a case was opened or reopened' WHERE id = _request_id;
    INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details) VALUES (_r.order_id, _r.evidence_id, _me, 'deletion_cancelled', jsonb_build_object('request_id', _request_id, 'cases', _cases));
    RETURN 'cancelled_new_case';
  END IF;
  IF _r.first_approver IS NULL THEN
    UPDATE public.live_sale_video_deletion_requests SET first_approver = _me, first_approved_at = now(), first_justification = _justification WHERE id = _request_id;
    _new := 'pending';
  ELSE
    UPDATE public.live_sale_video_deletion_requests SET second_approver = _me, second_approved_at = now(), second_justification = _justification, status = 'approved' WHERE id = _request_id;
    _new := 'approved';
  END IF;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details) VALUES (_r.order_id, _r.evidence_id, _me, 'deletion_approval', jsonb_build_object('request_id', _request_id, 'justification', _justification, 'result', _new, 'cases', _cases));
  RETURN _new;
END $$;

CREATE FUNCTION public.live_evidence_reject_video_deletion(_request_id uuid, _note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r record;
BEGIN
  IF NOT public.live_evidence_is_approver(auth.uid()) THEN RAISE EXCEPTION 'owner or admin required'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'a written note is required'; END IF;
  UPDATE public.live_sale_video_deletion_requests SET status = 'rejected', closed_by = auth.uid(), closed_at = now(), closing_note = _note
    WHERE id = _request_id AND status IN ('pending','approved') RETURNING * INTO _r;
  IF NOT FOUND THEN RAISE EXCEPTION 'request is not open'; END IF;
  INSERT INTO public.live_sale_evidence_audit (order_id, evidence_id, actor_id, action, details) VALUES (_r.order_id, _r.evidence_id, auth.uid(), 'deletion_rejected', jsonb_build_object('request_id', _request_id, 'note', _note));
END $$;

REVOKE ALL ON FUNCTION
  public.live_evidence_audit_is_permanent(), public.live_evidence_is_approver(uuid), public.live_evidence_cases(uuid), public.live_evidence_delivery_confirmed_at(uuid),
  public.live_evidence_refresh_summary(uuid), public.live_evidence_record(uuid, uuid, text, text, text, text, integer, text, timestamptz, integer, text[]),
  public.live_evidence_confirm_playback(uuid, uuid, text, text[]), public.live_evidence_fail(uuid, uuid, text, text, text, boolean),
  public.live_evidence_viewer_role(uuid, uuid), public.live_evidence_sweep_missing(), public.live_evidence_retention_candidates(integer),
  public.live_evidence_claim_video_deletion(uuid, text, uuid), public.live_evidence_finish_video_deletion(uuid),
  public.live_evidence_place_hold(uuid, text, text), public.live_evidence_release_hold(uuid, text), public.live_evidence_request_video_deletion(uuid, text),
  public.live_evidence_approve_video_deletion(uuid, text), public.live_evidence_reject_video_deletion(uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.live_evidence_is_approver(uuid), public.live_evidence_cases(uuid), public.live_evidence_delivery_confirmed_at(uuid),
  public.live_evidence_refresh_summary(uuid), public.live_evidence_record(uuid, uuid, text, text, text, text, integer, text, timestamptz, integer, text[]),
  public.live_evidence_confirm_playback(uuid, uuid, text, text[]), public.live_evidence_fail(uuid, uuid, text, text, text, boolean),
  public.live_evidence_viewer_role(uuid, uuid), public.live_evidence_sweep_missing(), public.live_evidence_retention_candidates(integer),
  public.live_evidence_claim_video_deletion(uuid, text, uuid), public.live_evidence_finish_video_deletion(uuid)
TO service_role;
GRANT EXECUTE ON FUNCTION
  public.live_evidence_place_hold(uuid, text, text), public.live_evidence_release_hold(uuid, text), public.live_evidence_request_video_deletion(uuid, text),
  public.live_evidence_approve_video_deletion(uuid, text), public.live_evidence_reject_video_deletion(uuid, text)
TO authenticated, service_role;
