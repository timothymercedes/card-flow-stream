-- order-returns: a delivered order may be returned within three days; the seller decides routine requests.
-- Owner/Admin are involved only after a member escalates. A return label is bought only by the server, its postage
-- is withheld from the buyer's refund, and the refund is released only after carrier-confirmed delivery back.
-- Adds one private-by-default table and controlled functions. It changes no existing order, payment or refund rule.
CREATE TABLE public.order_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','declined','label_ready','in_transit','delivered','refund_pending','refunded','cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  request_deadline_at timestamptz NOT NULL,
  order_delivered_at timestamptz NOT NULL,
  decided_at timestamptz,
  decided_by uuid,
  decision_note text,
  staff_requested boolean NOT NULL DEFAULT false,
  staff_requested_at timestamptz,
  label_shipment_id text,
  label_tracking_number text,
  label_url text,
  label_carrier text,
  label_postage_cents integer CHECK (label_postage_cents IS NULL OR label_postage_cents >= 0),
  label_created_at timestamptz,
  label_purchase_started_at timestamptz,
  return_delivered_at timestamptz,
  refund_id text,
  refund_cents integer CHECK (refund_cents IS NULL OR refund_cents >= 0),
  refunded_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX order_returns_one_open ON public.order_returns(order_id)
  WHERE status NOT IN ('declined','cancelled');
CREATE INDEX order_returns_buyer ON public.order_returns(buyer_id, created_at DESC);
CREATE INDEX order_returns_seller ON public.order_returns(seller_id, created_at DESC);
CREATE INDEX order_returns_staff_open ON public.order_returns(staff_requested, requested_at) WHERE staff_requested AND status <> 'refunded';
ALTER TABLE public.order_returns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_returns FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_returns TO authenticated;
GRANT ALL ON public.order_returns TO service_role;
CREATE POLICY "Return participants read" ON public.order_returns FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()) OR seller_id = (SELECT auth.uid())
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR (SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)));
CREATE TRIGGER trg_order_returns_updated BEFORE UPDATE ON public.order_returns FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- The first genuine delivery starts the three-day window. A later status update cannot extend it.
CREATE FUNCTION public.order_return_delivery_at(o public.orders) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT min(v) FROM (VALUES (o.carrier_delivered_at), (o.delivered_at), (o.buyer_received_at)) AS d(v) WHERE v IS NOT NULL
$$;

CREATE FUNCTION public.request_order_return(_order_id uuid, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _o public.orders; _delivered timestamptz; _id uuid;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to request a return' USING ERRCODE='42501'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 OR length(_reason) > 500 THEN RAISE EXCEPTION 'Add a reason between 3 and 500 characters' USING ERRCODE='22023'; END IF;
  SELECT * INTO _o FROM public.orders WHERE id=_order_id;
  IF NOT FOUND OR _o.buyer_id <> _me THEN RAISE EXCEPTION 'Only the buyer can request this return' USING ERRCODE='42501'; END IF;
  IF _o.payment_status <> 'paid' THEN RAISE EXCEPTION 'Only a paid order can be returned' USING ERRCODE='22023'; END IF;
  IF _o.status IN ('cancelled','refunded') THEN RAISE EXCEPTION 'This order is already closed' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_pickup_details p WHERE p.order_id=_o.id) THEN RAISE EXCEPTION 'Local Pickup returns need a separate handoff, not a return label' USING ERRCODE='22023'; END IF;
  IF _o.buyer_id = _o.seller_id AND _o.listing_id IS NULL AND _o.stream_id IS NULL THEN RAISE EXCEPTION 'This test order cannot start a return' USING ERRCODE='22023'; END IF;
  _delivered := public.order_return_delivery_at(_o);
  IF _delivered IS NULL OR (_o.status NOT IN ('delivered','completed') AND _o.shipping_status::text <> 'delivered') THEN
    RAISE EXCEPTION 'Delivery has not been confirmed yet' USING ERRCODE='22023';
  END IF;
  IF now() > _delivered + interval '3 days' THEN RAISE EXCEPTION 'The 3-day return window has closed' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_returns r WHERE r.order_id=_o.id AND r.status NOT IN ('declined','cancelled')) THEN
    RAISE EXCEPTION 'A return is already open for this order' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.order_returns(order_id,buyer_id,seller_id,reason,request_deadline_at,order_delivered_at)
  VALUES (_o.id,_o.buyer_id,_o.seller_id,btrim(_reason),_delivered + interval '3 days',_delivered) RETURNING id INTO _id;
  BEGIN PERFORM public.notify_user(_user_id=>_o.seller_id,_type=>'order',_category=>'orders',_body=>'Return requested for "'||left(_o.title,80)||'". Open Seller Hub to approve or decline it.',_link=>'/store/manage/orders'); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN _id;
END $$;

CREATE FUNCTION public.decide_order_return(_id uuid, _decision text, _note text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _r public.order_returns; _o public.orders; _staff boolean := false;
BEGIN
  IF _me IS NULL OR _decision NOT IN ('approved','declined') THEN RAISE EXCEPTION 'Choose approve or decline' USING ERRCODE='22023'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR _r.status <> 'requested' THEN RETURN false; END IF;
  SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
  IF _me <> _r.seller_id THEN
    _staff := true;
    IF NOT _r.staff_requested OR NOT (public.has_role(_me,'admin'::public.app_role) OR public.has_role(_me,'owner'::public.app_role)) THEN
      RAISE EXCEPTION 'The seller decides this return unless it is escalated' USING ERRCODE='42501';
    END IF;
    IF _me IN (_r.buyer_id,_r.seller_id) THEN RAISE EXCEPTION 'A staff member cannot decide a return on an order they bought or sold' USING ERRCODE='42501'; END IF;
    IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your personal access code first' USING ERRCODE='42501'; END IF;
  END IF;
  IF _decision='declined' AND (_note IS NULL OR length(btrim(_note)) < 3) THEN RAISE EXCEPTION 'Add a short reason for declining' USING ERRCODE='22023'; END IF;
  UPDATE public.order_returns SET status=_decision,decided_at=now(),decided_by=_me,decision_note=NULLIF(btrim(_note),'') WHERE id=_id;
  IF _staff THEN
    INSERT INTO public.admin_action_log(admin_id,action,target_table,target_id,subject_user_id,reason,after_state)
    VALUES (_me,'order_return_'||_decision,'order_returns',_id,_r.seller_id,COALESCE(_note,'staff decision'),jsonb_build_object('order_id',_r.order_id,'status',_decision));
  END IF;
  BEGIN PERFORM public.notify_user(_user_id=>_r.buyer_id,_type=>'order',_category=>'orders',_body=>'Your return request was '||_decision||' for "'||left(_o.title,80)||'".',_link=>'/orders'); EXCEPTION WHEN OTHERS THEN NULL; END;
  IF _staff THEN BEGIN PERFORM public.notify_user(_user_id=>_r.seller_id,_type=>'order',_category=>'orders',_body=>'PullBid Live '||_decision||' the return for "'||left(_o.title,80)||'".',_link=>'/store/manage/orders'); EXCEPTION WHEN OTHERS THEN NULL; END; END IF;
  RETURN true;
END $$;

-- A member explicitly asks PullBid Live to step in. Routine requests and approvals never call this.
CREATE FUNCTION public.escalate_order_return(_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _r public.order_returns; _o public.orders;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to ask for help' USING ERRCODE='42501'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR _me NOT IN (_r.buyer_id,_r.seller_id) THEN RAISE EXCEPTION 'Only the buyer or seller can ask for help' USING ERRCODE='42501'; END IF;
  IF _r.status IN ('refunded','cancelled') THEN RETURN false; END IF;
  IF _r.staff_requested THEN RETURN true; END IF;
  UPDATE public.order_returns SET staff_requested=true,staff_requested_at=now() WHERE id=_id;
  SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
  PERFORM public.staff_notify(ARRAY['owner','admin'],'Return help requested for order '||COALESCE(_o.order_number,left(_o.id::text,8))||' "'||left(_o.title,80)||'".','/admin?tab=orders&filter=returns',ARRAY[_me]);
  RETURN true;
END $$;

-- The server alone writes the purchased EasyPost label. The postage is later withheld from the buyer's refund.
CREATE FUNCTION public.claim_order_return_label(_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Server only' USING ERRCODE='42501'; END IF;
  UPDATE public.order_returns SET label_purchase_started_at=now()
   WHERE id=_id AND status='approved' AND label_shipment_id IS NULL AND label_purchase_started_at IS NULL;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.release_order_return_label_claim(_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Server only' USING ERRCODE='42501'; END IF;
  UPDATE public.order_returns SET label_purchase_started_at=NULL
   WHERE id=_id AND status='approved' AND label_shipment_id IS NULL;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.record_order_return_label(_id uuid, _shipment text, _tracking text, _url text, _carrier text, _postage_cents integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Server only' USING ERRCODE='42501'; END IF;
  IF _postage_cents IS NULL OR _postage_cents < 0 OR _shipment IS NULL OR _tracking IS NULL OR _url IS NULL THEN RAISE EXCEPTION 'Incomplete return label' USING ERRCODE='22023'; END IF;
  UPDATE public.order_returns SET status='label_ready',label_shipment_id=_shipment,label_tracking_number=_tracking,label_url=_url,label_carrier=_carrier,label_postage_cents=_postage_cents,label_created_at=now(),label_purchase_started_at=NULL,last_error=NULL
   WHERE id=_id AND status IN ('approved','label_ready') AND (label_shipment_id IS NULL OR label_shipment_id=_shipment);
  IF NOT FOUND THEN RAISE EXCEPTION 'Return is not ready for this label' USING ERRCODE='22023'; END IF;
  RETURN true;
END $$;

-- Signed carrier notices call this through the server. It records delivery evidence, never a payment result.
CREATE FUNCTION public.record_order_return_tracking(_shipment text, _tracking text, _status text, _occurred_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r public.order_returns;
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Server only' USING ERRCODE='42501'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE label_shipment_id=_shipment FOR UPDATE;
  IF NOT FOUND OR _r.label_tracking_number <> _tracking THEN RETURN NULL; END IF;
  IF _r.status IN ('refunded','cancelled','declined') THEN RETURN _r.id; END IF;
  IF _status='delivered' THEN
    UPDATE public.order_returns SET status='delivered',return_delivered_at=COALESCE(return_delivered_at,_occurred_at),last_error=NULL WHERE id=_r.id;
  ELSIF _status IN ('in_transit','out_for_delivery','available_for_pickup') AND _r.status IN ('label_ready','in_transit') THEN
    UPDATE public.order_returns SET status='in_transit' WHERE id=_r.id;
  END IF;
  RETURN _r.id;
END $$;

CREATE FUNCTION public.record_order_return_refund(_id uuid, _refund_id text, _refund_cents integer, _success boolean, _error text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r public.order_returns; _o public.orders;
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Server only' USING ERRCODE='42501'; END IF;
  IF _success THEN
    IF _refund_id IS NULL OR _refund_cents IS NULL OR _refund_cents < 0 THEN RAISE EXCEPTION 'Incomplete refund confirmation' USING ERRCODE='22023'; END IF;
    IF EXISTS (SELECT 1 FROM public.order_returns WHERE id=_id AND status='refunded' AND refund_id=_refund_id) THEN RETURN false; END IF;
    UPDATE public.order_returns SET status='refunded',refund_id=_refund_id,refund_cents=_refund_cents,refunded_at=now(),last_error=NULL WHERE id=_id AND status IN ('delivered','refund_pending');
  ELSE
    UPDATE public.order_returns SET status='refund_pending',last_error=left(COALESCE(_error,'Refund not confirmed'),500) WHERE id=_id AND status IN ('delivered','refund_pending');
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return is not ready for a refund update' USING ERRCODE='22023'; END IF;
  IF _success THEN
    SELECT * INTO _r FROM public.order_returns WHERE id=_id;
    SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
    BEGIN PERFORM public.notify_user(_user_id=>_r.buyer_id,_type=>'order',_category=>'orders',_body=>'Your return refund of $'||to_char(_refund_cents/100.0,'FM999999990.00')||' for "'||left(_o.title,80)||'" has been sent. Funds return to your card in 5–10 business days.',_link=>'/orders'); EXCEPTION WHEN OTHERS THEN NULL; END;
    BEGIN PERFORM public.notify_user(_user_id=>_r.seller_id,_type=>'order',_category=>'orders',_body=>'Return refund recorded for "'||left(_o.title,80)||'".',_link=>'/store/manage/orders'); EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.order_return_delivery_at(public.orders) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.order_return_delivery_at(public.orders) TO service_role;
REVOKE ALL ON FUNCTION public.request_order_return(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_order_return(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.decide_order_return(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.decide_order_return(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.escalate_order_return(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_order_return(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.claim_order_return_label(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_return_label(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.release_order_return_label_claim(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.release_order_return_label_claim(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.record_order_return_label(uuid,text,text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_return_label(uuid,text,text,text,text,integer) TO service_role;
REVOKE ALL ON FUNCTION public.record_order_return_tracking(text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_return_tracking(text,text,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.record_order_return_refund(uuid,text,integer,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_return_refund(uuid,text,integer,boolean,text) TO service_role;
