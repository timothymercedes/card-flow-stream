-- staff-order-exceptions: overdue shipments and paid cancellations still owed a refund become staff cases, once each,
-- and staff get one in-app notice for a new case or a new member request for help.
-- Adds one table, five functions and two triggers. Changes no existing function, rule, order or notice.
-- The deadline is the order's own ship-by time (orders.shipping_due_at); when that time is moved, the case closes and a
-- new one opens only after the new time passes. Local Pickup orders and test fixtures are never cases.
CREATE TABLE public.order_staff_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('overdue_shipment', 'cancelled_refund_due')),
  seller_id uuid NOT NULL,
  buyer_id uuid NOT NULL,
  due_at timestamptz NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text CHECK (resolution IN ('shipped', 'cancelled', 'deadline_changed', 'local_pickup', 'refunded', 'reinstated', 'staff_resolved')),
  resolution_note text,
  CONSTRAINT order_staff_exceptions_once UNIQUE (order_id, kind, due_at),
  CONSTRAINT order_staff_exceptions_resolved CHECK ((resolved_at IS NULL) = (resolution IS NULL))
);
CREATE INDEX order_staff_exceptions_open ON public.order_staff_exceptions (opened_at) WHERE resolved_at IS NULL;
ALTER TABLE public.order_staff_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_staff_exceptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_staff_exceptions TO authenticated;
GRANT ALL ON public.order_staff_exceptions TO service_role;
-- Owners and administrators read the cases; nobody writes them from a browser.
CREATE POLICY "Owners and administrators read order cases" ON public.order_staff_exceptions FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)));

-- Why a case is finished, or NULL while it still needs staff.
CREATE FUNCTION public.order_exception_outcome(_kind text, _due timestamptz, o public.orders) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _kind = 'overdue_shipment' THEN CASE
      WHEN o.status IN ('cancelled', 'refunded') THEN 'cancelled'
      WHEN o.payment_status = 'refunded' OR COALESCE(o.refunded_amount, 0) >= o.amount THEN 'refunded'
      WHEN o.status IN ('shipped', 'delivered') OR o.shipped_at IS NOT NULL OR o.first_scan_at IS NOT NULL OR o.dropoff_scanned_at IS NOT NULL
        OR o.shipping_status::text NOT IN ('pending_shipment', 'label_created') THEN 'shipped'
      WHEN EXISTS (SELECT 1 FROM public.order_pickup_details d WHERE d.order_id = o.id) THEN 'local_pickup'
      WHEN o.shipping_due_at IS NULL OR o.shipping_due_at > _due THEN 'deadline_changed'
    END
    WHEN _kind = 'cancelled_refund_due' THEN CASE
      WHEN o.payment_status = 'refunded' OR COALESCE(o.refunded_amount, 0) >= o.amount THEN 'refunded'
      WHEN o.status IS DISTINCT FROM 'cancelled' THEN 'reinstated'
    END
  END
$$;

-- One in-app notice to each staff account holding one of the roles. It uses the existing notice step, so each
-- person's own notification choices and quiet hours apply; a failure for one account never stops the others.
CREATE FUNCTION public.staff_notify(_roles text[], _body text, _link text, _exclude uuid[] DEFAULT '{}') RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _u uuid; _sent integer := 0;
BEGIN
  FOR _u IN SELECT DISTINCT r.user_id FROM public.user_roles r
            WHERE r.role::text = ANY(_roles) AND r.role::text IN ('owner', 'admin', 'moderator', 'support') AND NOT (r.user_id = ANY(COALESCE(_exclude, '{}'))) LOOP
    BEGIN
      IF public.notify_user(_user_id => _u, _type => 'system', _category => 'system', _body => left(_body, 500), _link => _link) IS NOT NULL THEN _sent := _sent + 1; END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN _sent;
END $$;

-- Run by the hourly shipping job. Closes finished cases, opens new ones once, and tells owners and administrators once.
CREATE FUNCTION public.order_exceptions_sweep() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _closed integer; _opened integer := 0; _r record;
BEGIN
  UPDATE public.order_staff_exceptions e
     SET resolved_at = now(), resolution = public.order_exception_outcome(e.kind, e.due_at, o)
    FROM public.orders o
   WHERE o.id = e.order_id AND e.resolved_at IS NULL AND public.order_exception_outcome(e.kind, e.due_at, o) IS NOT NULL;
  GET DIAGNOSTICS _closed = ROW_COUNT;

  FOR _r IN
    INSERT INTO public.order_staff_exceptions (order_id, kind, seller_id, buyer_id, due_at)
    SELECT o.id, 'overdue_shipment', o.seller_id, o.buyer_id, o.shipping_due_at
      FROM public.orders o
     WHERE o.payment_status = 'paid' AND COALESCE(o.status, 'pending') = 'pending'
       AND o.shipping_due_at IS NOT NULL AND o.shipping_due_at < now()
       AND public.order_exception_outcome('overdue_shipment', o.shipping_due_at, o) IS NULL
       AND NOT (o.buyer_id IS NOT DISTINCT FROM o.seller_id AND o.listing_id IS NULL AND o.stream_id IS NULL)
    UNION ALL
    SELECT o.id, 'cancelled_refund_due', o.seller_id, o.buyer_id, o.paid_at
      FROM public.orders o
     WHERE o.status = 'cancelled' AND o.payment_status = 'paid' AND o.paid_at IS NOT NULL
       AND public.order_exception_outcome('cancelled_refund_due', o.paid_at, o) IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.order_pickup_details d WHERE d.order_id = o.id)
       AND NOT (o.buyer_id IS NOT DISTINCT FROM o.seller_id AND o.listing_id IS NULL AND o.stream_id IS NULL)
    ON CONFLICT ON CONSTRAINT order_staff_exceptions_once DO NOTHING
    RETURNING order_id, kind
  LOOP
    _opened := _opened + 1;
    PERFORM public.staff_notify(ARRAY['owner', 'admin'],
      (SELECT CASE _r.kind WHEN 'overdue_shipment' THEN 'Overdue shipment: order ' ELSE 'Refund needed: cancelled paid order ' END
              || COALESCE(o.order_number, left(o.id::text, 8)) || ' "' || left(o.title, 80) || '"'
              || CASE _r.kind WHEN 'overdue_shipment' THEN ' passed its ship-by time and has not shipped.' ELSE ' has not been refunded.' END
         FROM public.orders o WHERE o.id = _r.order_id),
      '/admin?tab=orders&filter=exceptions');
  END LOOP;
  RETURN jsonb_build_object('closed', _closed, 'opened', _opened);
END $$;

-- A case closes the moment the order ships, is cancelled, is refunded or gets a later ship-by time.
-- It can never stop an order from being saved.
CREATE FUNCTION public.orders_close_staff_exceptions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    UPDATE public.order_staff_exceptions e
       SET resolved_at = now(), resolution = public.order_exception_outcome(e.kind, e.due_at, NEW)
     WHERE e.order_id = NEW.id AND e.resolved_at IS NULL AND public.order_exception_outcome(e.kind, e.due_at, NEW) IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER zy_orders_close_staff_exceptions
  AFTER UPDATE OF status, shipped_at, first_scan_at, dropoff_scanned_at, shipping_status, payment_status, refunded_amount, shipping_due_at
  ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_close_staff_exceptions();

-- An owner or administrator closes a case by hand, with a note, never on an order they bought or sold themselves.
CREATE FUNCTION public.staff_resolve_order_exception(_id uuid, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _e public.order_staff_exceptions;
BEGIN
  IF _me IS NULL OR NOT (public.has_role(_me, 'admin'::public.app_role) OR public.has_role(_me, 'owner'::public.app_role)) THEN
    RAISE EXCEPTION 'Only an owner or administrator can resolve this case' USING ERRCODE = '42501';
  END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your personal access code first' USING ERRCODE = '42501'; END IF;
  IF _note IS NULL OR length(btrim(_note)) < 3 OR length(_note) > 500 THEN RAISE EXCEPTION 'Add a short note saying how this was resolved' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _e FROM public.order_staff_exceptions WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR _e.resolved_at IS NOT NULL THEN RETURN false; END IF;
  IF _me IN (_e.seller_id, _e.buyer_id) THEN
    RAISE EXCEPTION 'A staff member cannot resolve a case on an order they bought or sold' USING ERRCODE = '42501';
  END IF;
  UPDATE public.order_staff_exceptions SET resolved_at = now(), resolved_by = _me, resolution = 'staff_resolved', resolution_note = btrim(_note) WHERE id = _id;
  INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, subject_user_id, reason, after_state)
  VALUES (_me, 'order_exception_resolved', 'order_staff_exceptions', _id, _e.seller_id, btrim(_note), jsonb_build_object('order_id', _e.order_id, 'kind', _e.kind));
  RETURN true;
END $$;

-- A member asking PullBid Live to step in on an order tells owners and administrators once, at that moment.
CREATE FUNCTION public.order_cancellations_notify_staff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM public.staff_notify(ARRAY['owner', 'admin'],
      (SELECT 'Help request: the ' || NEW.requested_by_role || ' asked PullBid Live to step in on order '
              || COALESCE(o.order_number, left(o.id::text, 8)) || ' "' || left(o.title, 80) || '".' FROM public.orders o WHERE o.id = NEW.order_id),
      '/admin?tab=orders&filter=requests', array_remove(ARRAY[auth.uid()], NULL));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_cancellations_notify_staff AFTER UPDATE OF admin_requested ON public.order_cancellations
  FOR EACH ROW WHEN (NEW.admin_requested AND NOT OLD.admin_requested) EXECUTE FUNCTION public.order_cancellations_notify_staff();

REVOKE ALL ON FUNCTION public.order_exception_outcome(text, timestamptz, public.orders) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_notify(text[], text, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_exceptions_sweep() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.orders_close_staff_exceptions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_cancellations_notify_staff() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_resolve_order_exception(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_exceptions_sweep() TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_resolve_order_exception(uuid, text) TO authenticated, service_role;
