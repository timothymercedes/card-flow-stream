-- Locked label files. Once a package is verified, accepted, fulfilled or its order is closed, the carrier's label file
-- address leaves the order (which the seller's browser can read) and is kept where only the server can read it.
-- A reprint needs a staff authorization: owner or administrator, personal code entered, a written reason, never on an
-- order they bought or sold, valid 30 minutes, used once, and recorded. Nothing here buys, voids or changes postage.

CREATE TABLE public.order_label_files (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  label_url text NOT NULL,
  locked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_label_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_label_files FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_label_files TO service_role;

CREATE TABLE public.order_label_reprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL,
  authorized_by uuid NOT NULL,
  reason text NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX order_label_reprints_order_idx ON public.order_label_reprints (order_id, expires_at DESC);
ALTER TABLE public.order_label_reprints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_label_reprints FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_label_reprints TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_label_reprints TO service_role;
-- Staff see the record; the seller sees only that their own order has an authorization (to show the print button).
CREATE POLICY "Staff read label reprint authorizations" ON public.order_label_reprints FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'owner'::public.app_role));
CREATE POLICY "Sellers read their own label reprint authorizations" ON public.order_label_reprints FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()));

-- The same rule the server uses for ordinary label access (sellerLabelAccessProblem in src/lib/shippingStages.ts).
CREATE FUNCTION public.order_label_locked(_o public.orders) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT _o.dropoff_scanned_at IS NOT NULL
      OR COALESCE(_o.prep_status, '') IN ('ready_for_dropoff', 'shipped', 'delivered')
      OR _o.envelope_mailed_at IS NOT NULL OR _o.first_scan_at IS NOT NULL OR _o.shipped_at IS NOT NULL OR _o.carrier_delivered_at IS NOT NULL
      OR COALESCE(_o.status, '') IN ('shipped', 'in_transit', 'delivered', 'completed', 'cancelled', 'canceled', 'refunded')
      OR COALESCE(_o.shipping_status::text, '') IN ('shipped', 'in_transit', 'delivered')
      OR COALESCE(_o.payment_status, '') = 'refunded'
$$;
REVOKE ALL ON FUNCTION public.order_label_locked(public.orders) FROM PUBLIC, anon, authenticated;

-- Runs last among the order's before-save steps. It can never stop an order from saving: if keeping the file address
-- fails for any reason, the order saves unchanged and the server's own check still refuses the label.
CREATE FUNCTION public.orders_lock_label_file() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.label_url IS NOT NULL AND public.order_label_locked(NEW) THEN
    BEGIN
      INSERT INTO public.order_label_files (order_id, label_url) VALUES (NEW.id, NEW.label_url)
      ON CONFLICT (order_id) DO UPDATE SET label_url = EXCLUDED.label_url, locked_at = now();
      NEW.label_url := NULL;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_lock_label_file() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zzzzzz_orders_lock_label_file BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_lock_label_file();

CREATE FUNCTION public.staff_authorize_label_reprint(_order uuid, _reason text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _o public.orders; _until timestamptz := now() + interval '30 minutes'; _id uuid;
BEGIN
  IF _me IS NULL OR NOT (public.has_role(_me, 'admin'::public.app_role) OR public.has_role(_me, 'owner'::public.app_role)) THEN
    RAISE EXCEPTION 'Only an owner or administrator can authorize a label reprint' USING ERRCODE = '42501';
  END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your personal access code first' USING ERRCODE = '42501'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 OR length(_reason) > 500 THEN RAISE EXCEPTION 'Add a short reason for this reprint' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _o FROM public.orders WHERE id = _order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF _me IN (_o.seller_id, _o.buyer_id) THEN
    RAISE EXCEPTION 'A staff member cannot authorize a reprint on an order they bought or sold' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(_o.payment_status, '') <> 'paid' OR COALESCE(_o.status, '') IN ('cancelled', 'canceled', 'refunded') THEN
    RAISE EXCEPTION 'This order is closed. Its label cannot be reprinted' USING ERRCODE = '22023';
  END IF;
  IF NOT public.order_label_locked(_o) THEN RAISE EXCEPTION 'This label is not locked. The seller can still print it' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_label_reprints WHERE order_id = _order AND used_at IS NULL AND expires_at > now()) THEN
    RAISE EXCEPTION 'A reprint is already authorized for this order' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.order_label_reprints (order_id, seller_id, authorized_by, reason, expires_at)
  VALUES (_order, _o.seller_id, _me, btrim(_reason), _until) RETURNING id INTO _id;
  INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, subject_user_id, reason, after_state)
  VALUES (_me, 'label_reprint_authorized', 'order_label_reprints', _id, _o.seller_id, btrim(_reason), jsonb_build_object('order_id', _order, 'expires_at', _until));
  BEGIN
    PERFORM public.notify_user(_user_id => _o.seller_id, _type => 'shipping', _category => 'orders',
      _body => 'PullBid Live authorized one label reprint for order ' || COALESCE(_o.order_number, left(_o.id::text, 8)) || '. It can be used once in the next 30 minutes.',
      _link => '/store/manage/orders?order=' || _o.id::text);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN _until;
END $$;
REVOKE ALL ON FUNCTION public.staff_authorize_label_reprint(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_authorize_label_reprint(uuid, text) TO authenticated, service_role;
