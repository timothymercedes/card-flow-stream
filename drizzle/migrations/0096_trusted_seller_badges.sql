CREATE TABLE public.seller_badge_status (
  seller_id uuid PRIMARY KEY,
  trusted_eligible boolean NOT NULL DEFAULT false,
  trusted_active boolean NOT NULL DEFAULT false,
  admin_state text NOT NULL DEFAULT 'none' CHECK (admin_state IN ('none','suspended','revoked')),
  admin_note text,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.seller_badge_status TO authenticated;
GRANT ALL ON public.seller_badge_status TO service_role;
ALTER TABLE public.seller_badge_status ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Sellers read own badge status" ON public.seller_badge_status FOR SELECT TO authenticated USING (seller_id = auth.uid());
CREATE POLICY "Staff read badge status" ON public.seller_badge_status FOR SELECT TO authenticated USING (public.is_staff_member(auth.uid()));

CREATE TABLE public.seller_badge_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  action text NOT NULL,
  actor_id uuid,
  note text,
  metrics jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_badge_audit_seller_idx ON public.seller_badge_audit (seller_id, created_at DESC);
GRANT SELECT ON public.seller_badge_audit TO authenticated;
GRANT ALL ON public.seller_badge_audit TO service_role;
ALTER TABLE public.seller_badge_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read badge audit" ON public.seller_badge_audit FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'));

CREATE OR REPLACE FUNCTION public.compute_trusted_seller_metrics(_seller uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _delivered int; _failed int; _paid int; _cancels int; _disputes int; _suspended boolean;
  _fulfill numeric; _cancel_rate numeric; _eligible boolean;
BEGIN
  SELECT
    count(*) FILTER (WHERE shipping_status = 'delivered' OR delivered_at IS NOT NULL),
    count(*) FILTER (WHERE shipping_status IN ('delivery_failed','returned','lost_package')
                      OR (status = 'cancelled' AND paid_at IS NOT NULL)
                      OR payment_status = 'refunded'),
    count(*) FILTER (WHERE paid_at IS NOT NULL OR payment_status IN ('paid','refunded'))
  INTO _delivered, _failed, _paid
  FROM public.orders WHERE seller_id = _seller;

  SELECT count(*) INTO _cancels FROM public.order_cancellations c
    JOIN public.orders o ON o.id = c.order_id
   WHERE o.seller_id = _seller AND c.requested_by_role = 'seller' AND c.status = 'accepted';

  SELECT count(*) INTO _disputes FROM public.disputes
   WHERE seller_id = _seller
     AND lower(coalesce(status,'')) NOT IN ('closed','resolved','rejected','dismissed','withdrawn','cancelled',
       'resolved_refund','resolved_rebook','resolved_partial');

  _suspended := public.is_user_suspended(_seller);
  _fulfill := CASE WHEN (_delivered + _failed) > 0 THEN round(100.0 * _delivered / (_delivered + _failed), 1) ELSE 0 END;
  _cancel_rate := CASE WHEN _paid > 0 THEN round(100.0 * _cancels / _paid, 1) ELSE 0 END;
  _eligible := _delivered >= 25 AND _fulfill >= 95 AND _cancel_rate <= 3 AND _disputes = 0 AND NOT _suspended;

  RETURN jsonb_build_object(
    'delivered', _delivered, 'required_delivered', 25,
    'fulfillment_rate', _fulfill, 'required_fulfillment', 95,
    'cancellation_rate', _cancel_rate, 'max_cancellation', 3,
    'open_disputes', _disputes, 'suspended', _suspended, 'eligible', _eligible);
END $$;
REVOKE ALL ON FUNCTION public.compute_trusted_seller_metrics(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.evaluate_trusted_seller(_seller uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _m jsonb; _eligible boolean; _prev public.seller_badge_status; _active boolean;
BEGIN
  IF _seller IS NULL THEN RETURN false; END IF;
  _m := public.compute_trusted_seller_metrics(_seller);
  _eligible := (_m->>'eligible')::boolean;
  SELECT * INTO _prev FROM public.seller_badge_status WHERE seller_id = _seller FOR UPDATE;
  _active := _eligible AND coalesce(_prev.admin_state,'none') = 'none';
  INSERT INTO public.seller_badge_status (seller_id, trusted_eligible, trusted_active, metrics, evaluated_at, updated_at)
  VALUES (_seller, _eligible, _active, _m, now(), now())
  ON CONFLICT (seller_id) DO UPDATE SET trusted_eligible = EXCLUDED.trusted_eligible,
    trusted_active = EXCLUDED.trusted_active, metrics = EXCLUDED.metrics, evaluated_at = now(),
    updated_at = CASE WHEN seller_badge_status.trusted_active IS DISTINCT FROM EXCLUDED.trusted_active THEN now() ELSE seller_badge_status.updated_at END;
  IF coalesce(_prev.trusted_active, false) IS DISTINCT FROM _active THEN
    INSERT INTO public.seller_badge_audit (seller_id, action, metrics, note)
    VALUES (_seller, CASE WHEN _active THEN 'auto_granted' ELSE 'auto_removed' END, _m,
            CASE WHEN _active THEN 'Met all Trusted Seller requirements' ELSE 'No longer meets Trusted Seller requirements' END);
  END IF;
  RETURN _active;
END $$;
REVOKE ALL ON FUNCTION public.evaluate_trusted_seller(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_trusted_seller(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.reevaluate_all_trusted_sellers()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _n int := 0;
BEGIN
  FOR _id IN SELECT id FROM public.profiles WHERE seller_status = 'approved'
             UNION SELECT seller_id FROM public.seller_badge_status LOOP
    BEGIN PERFORM public.evaluate_trusted_seller(_id); _n := _n + 1;
    EXCEPTION WHEN others THEN RAISE WARNING 'trusted eval failed for %: %', _id, SQLERRM; END;
  END LOOP;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.reevaluate_all_trusted_sellers() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_reevaluate_trusted_seller()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _sid uuid;
BEGIN
  IF TG_TABLE_NAME = 'order_cancellations' THEN
    SELECT seller_id INTO _sid FROM public.orders WHERE id = NEW.order_id;
  ELSE
    _sid := NEW.seller_id;
  END IF;
  BEGIN PERFORM public.evaluate_trusted_seller(_sid);
  EXCEPTION WHEN others THEN RAISE WARNING 'trusted seller reevaluation skipped: %', SQLERRM; END;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_orders_trusted_seller AFTER UPDATE OF shipping_status, payment_status, status, delivered_at ON public.orders
  FOR EACH ROW WHEN (OLD.shipping_status IS DISTINCT FROM NEW.shipping_status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status
                     OR OLD.status IS DISTINCT FROM NEW.status OR OLD.delivered_at IS DISTINCT FROM NEW.delivered_at)
  EXECUTE FUNCTION public.trg_reevaluate_trusted_seller();
CREATE TRIGGER trg_disputes_trusted_seller AFTER INSERT OR UPDATE OF status ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.trg_reevaluate_trusted_seller();
CREATE TRIGGER trg_cancellations_trusted_seller AFTER INSERT OR UPDATE OF status ON public.order_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.trg_reevaluate_trusted_seller();

CREATE OR REPLACE FUNCTION public.get_profile_badges(_user_id uuid)
RETURNS TABLE(badge text, label text, tier text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _p record; _role text;
BEGIN
  SELECT r.role::text INTO _role FROM public.user_roles r WHERE r.user_id = _user_id
    AND r.role IN ('owner','admin','moderator','support')
    ORDER BY array_position(ARRAY['owner','admin','moderator','support'], r.role::text) LIMIT 1;
  IF _role IS NOT NULL THEN
    badge := _role; label := initcap(_role); tier := 'staff'; RETURN NEXT;
  END IF;
  SELECT verification_status, live_verified, seller_status INTO _p FROM public.profiles WHERE id = _user_id;
  IF _p.verification_status IN ('approved','verified') OR coalesce(_p.live_verified,false) THEN
    badge := 'verified'; label := 'Verified'; tier := 'identity'; RETURN NEXT;
  END IF;
  IF _p.seller_status = 'approved' THEN
    badge := 'approved_seller'; label := 'Approved Seller'; tier := 'seller'; RETURN NEXT;
  END IF;
  IF EXISTS (SELECT 1 FROM public.seller_badge_status s WHERE s.seller_id = _user_id AND s.trusted_active) THEN
    badge := 'trusted_seller'; label := 'Trusted Seller'; tier := 'trusted'; RETURN NEXT;
  END IF;
  RETURN;
END $$;
GRANT EXECUTE ON FUNCTION public.get_profile_badges(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_trusted_progress()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _s public.seller_badge_status;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM public.evaluate_trusted_seller(_uid);
  SELECT * INTO _s FROM public.seller_badge_status WHERE seller_id = _uid;
  RETURN _s.metrics || jsonb_build_object('active', _s.trusted_active, 'admin_state', _s.admin_state);
END $$;
REVOKE ALL ON FUNCTION public.get_my_trusted_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_trusted_progress() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_seller_badges()
RETURNS TABLE(seller_id uuid, username text, trusted_active boolean, trusted_eligible boolean, admin_state text, admin_note text, metrics jsonb, evaluated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY SELECT s.seller_id, p.username, s.trusted_active, s.trusted_eligible, s.admin_state, s.admin_note, s.metrics, s.evaluated_at
    FROM public.seller_badge_status s LEFT JOIN public.profiles p ON p.id = s.seller_id
    ORDER BY s.trusted_active DESC, (s.metrics->>'delivered')::int DESC NULLS LAST LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.admin_list_seller_badges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_seller_badges() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_seller_badge(_seller uuid, _action text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _before public.seller_badge_status; _state text;
BEGIN
  IF NOT (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner')) THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF _action NOT IN ('suspend','revoke','reinstate') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF length(btrim(coalesce(_note,''))) < 5 THEN RAISE EXCEPTION 'A note of at least 5 characters is required'; END IF;
  PERFORM public.evaluate_trusted_seller(_seller);
  SELECT * INTO _before FROM public.seller_badge_status WHERE seller_id = _seller FOR UPDATE;
  _state := CASE _action WHEN 'suspend' THEN 'suspended' WHEN 'revoke' THEN 'revoked' ELSE 'none' END;
  UPDATE public.seller_badge_status SET admin_state = _state, admin_note = btrim(_note),
    trusted_active = (_state = 'none' AND trusted_eligible), updated_at = now() WHERE seller_id = _seller;
  INSERT INTO public.seller_badge_audit (seller_id, action, actor_id, note, metrics)
    VALUES (_seller, 'admin_' || _action, _uid, btrim(_note), _before.metrics);
  INSERT INTO public.admin_action_log (admin_id, action, target_table, subject_user_id, before_state, after_state, reason)
    VALUES (_uid, 'seller_badge_' || _action, 'seller_badge_status', _seller,
      jsonb_build_object('admin_state', _before.admin_state, 'trusted_active', _before.trusted_active),
      jsonb_build_object('admin_state', _state), btrim(_note));
END $$;
REVOKE ALL ON FUNCTION public.admin_set_seller_badge(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_seller_badge(uuid, text, text) TO authenticated;

-- Existing seller badge list: Trusted now comes only from the earned status; Verified means identity only.
CREATE OR REPLACE FUNCTION public.get_seller_badges(_seller_id uuid)
 RETURNS TABLE(badge text, label text, tier text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _s record; _verified boolean; _live_verified boolean;
BEGIN
  SELECT * INTO _s FROM public.get_seller_stats(_seller_id);
  SELECT (verification_status IN ('verified','approved')), live_verified INTO _verified, _live_verified
  FROM public.profiles WHERE id = _seller_id;
  IF COALESCE(_verified, false) OR COALESCE(_live_verified, false) THEN
    badge := 'verified'; label := 'Verified'; tier := 'gold'; RETURN NEXT;
  END IF;
  IF EXISTS (SELECT 1 FROM public.seller_badge_status s WHERE s.seller_id = _seller_id AND s.trusted_active) THEN
    badge := 'trusted'; label := 'Trusted Seller'; tier := 'gold'; RETURN NEXT;
  END IF;
  IF _s.completed_sales >= 10 AND _s.avg_shipping_days IS NOT NULL AND _s.avg_shipping_days <= 1 THEN
    badge := 'same_day'; label := 'Same-Day Shipper'; tier := 'platinum'; RETURN NEXT;
  ELSIF _s.completed_sales >= 5 AND _s.avg_shipping_days IS NOT NULL AND _s.avg_shipping_days <= 2 THEN
    badge := 'fast'; label := 'Fast Shipper'; tier := 'silver'; RETURN NEXT;
  END IF;
  IF _s.review_count >= 10 AND _s.avg_rating >= 4.7 THEN
    badge := 'top_rated'; label := 'Top Rated'; tier := 'gold'; RETURN NEXT;
  END IF;
  RETURN;
END $function$;

SELECT public.reevaluate_all_trusted_sellers();
SELECT cron.schedule('reevaluate-trusted-sellers-daily', '17 7 * * *', $$SELECT public.reevaluate_all_trusted_sellers();$$);