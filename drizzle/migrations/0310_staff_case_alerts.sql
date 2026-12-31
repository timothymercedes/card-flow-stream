-- staff-case-alerts: every staff notice about a member's request for help or an overdue shipment is tied to its case,
-- sent once per staff member per case, removed from the bell when the case is resolved, and queued for a phone alert.
-- Adds one service-only table, four functions and three rules; replaces the body of three existing notice steps so they
-- name their case. Changes no order, payment, refund, return or cancellation rule and never blocks a save.
CREATE TABLE public.staff_case_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_key text NOT NULL CHECK (case_key ~ '^(exception|cancellation|return):[0-9a-f-]{36}$'),
  user_id uuid NOT NULL,
  notification_id uuid NOT NULL,
  body text NOT NULL,
  link text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  push_claimed_at timestamptz,
  cleared_at timestamptz
);
CREATE UNIQUE INDEX staff_case_notices_once ON public.staff_case_notices (case_key, user_id) WHERE cleared_at IS NULL;
CREATE INDEX staff_case_notices_push ON public.staff_case_notices (created_at) WHERE push_claimed_at IS NULL AND cleared_at IS NULL;
ALTER TABLE public.staff_case_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_case_notices FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_case_notices TO service_role;

-- One bell notice per staff member per open case. Uses the existing notice step, so each person's own notification
-- choices apply; a failure or a repeat for one account never stops the others.
CREATE FUNCTION public.staff_case_notify(_case_key text, _roles text[], _body text, _link text, _exclude uuid[] DEFAULT '{}') RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _u uuid; _n uuid; _sent integer := 0;
BEGIN
  FOR _u IN SELECT DISTINCT r.user_id FROM public.user_roles r
            WHERE r.role::text = ANY(_roles) AND r.role::text IN ('owner', 'admin', 'moderator', 'support') AND NOT (r.user_id = ANY(COALESCE(_exclude, '{}'))) LOOP
    BEGIN
      IF EXISTS (SELECT 1 FROM public.staff_case_notices s WHERE s.case_key = _case_key AND s.user_id = _u AND s.cleared_at IS NULL) THEN CONTINUE; END IF;
      _n := public.notify_user(_user_id => _u, _type => 'system', _category => 'system', _body => left(_body, 500), _link => _link);
      IF _n IS NOT NULL THEN
        -- A simultaneous repeat fails here on the once-per-case rule and takes its duplicate bell notice back with it.
        INSERT INTO public.staff_case_notices (case_key, user_id, notification_id, body, link) VALUES (_case_key, _u, _n, left(_body, 500), _link);
        _sent := _sent + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN _sent;
END $$;

-- The case is finished: its notices leave every staff bell and any phone alert not yet sent is dropped. Rows are kept.
CREATE FUNCTION public.staff_case_clear(_case_key text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n integer;
BEGIN
  UPDATE public.notifications n SET dismissed_at = now(), read = true
   WHERE n.dismissed_at IS NULL AND n.id IN (SELECT s.notification_id FROM public.staff_case_notices s WHERE s.case_key = _case_key AND s.cleared_at IS NULL);
  UPDATE public.staff_case_notices SET cleared_at = now() WHERE case_key = _case_key AND cleared_at IS NULL;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

-- The server takes each waiting phone alert exactly once. Alerts older than six hours are left as bell notices only.
CREATE FUNCTION public.staff_case_push_claim(_limit integer DEFAULT 50) RETURNS TABLE (user_id uuid, body text, link text, case_key text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.staff_case_notices s SET push_claimed_at = now()
   WHERE s.id IN (SELECT c.id FROM public.staff_case_notices c
                   WHERE c.push_claimed_at IS NULL AND c.cleared_at IS NULL AND c.created_at > now() - interval '6 hours'
                   ORDER BY c.created_at LIMIT LEAST(GREATEST(COALESCE(_limit, 50), 1), 200) FOR UPDATE SKIP LOCKED)
  RETURNING s.user_id, s.body, s.link, s.case_key
$$;

CREATE FUNCTION public.staff_case_clear_on_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN PERFORM public.staff_case_clear(TG_ARGV[0] || ':' || NEW.id::text); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_staff_case_clear_exception AFTER UPDATE OF resolved_at ON public.order_staff_exceptions
  FOR EACH ROW WHEN (NEW.resolved_at IS NOT NULL AND OLD.resolved_at IS NULL) EXECUTE FUNCTION public.staff_case_clear_on_change('exception');
CREATE TRIGGER trg_staff_case_clear_cancellation AFTER UPDATE OF status, resolved_at ON public.order_cancellations
  FOR EACH ROW WHEN (OLD.admin_requested AND (NEW.status IS DISTINCT FROM 'escalated' OR NEW.resolved_at IS NOT NULL)) EXECUTE FUNCTION public.staff_case_clear_on_change('cancellation');
CREATE TRIGGER trg_staff_case_clear_return AFTER UPDATE OF status ON public.order_returns
  FOR EACH ROW WHEN (OLD.staff_requested AND NEW.status NOT IN ('requested','approved','label_ready','in_transit','delivered','refund_pending')) EXECUTE FUNCTION public.staff_case_clear_on_change('return');

-- The three existing notice steps, unchanged except that each now names its case.
CREATE OR REPLACE FUNCTION public.order_exceptions_sweep() RETURNS jsonb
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
    RETURNING id, order_id, kind
  LOOP
    _opened := _opened + 1;
    PERFORM public.staff_case_notify('exception:' || _r.id::text, ARRAY['owner', 'admin'],
      (SELECT CASE _r.kind WHEN 'overdue_shipment' THEN 'Overdue shipment: order ' ELSE 'Refund needed: cancelled paid order ' END
              || COALESCE(o.order_number, left(o.id::text, 8)) || ' "' || left(o.title, 80) || '"'
              || CASE _r.kind WHEN 'overdue_shipment' THEN ' passed its ship-by time and has not shipped.' ELSE ' has not been refunded.' END
         FROM public.orders o WHERE o.id = _r.order_id),
      '/admin?tab=orders&filter=exceptions');
  END LOOP;
  RETURN jsonb_build_object('closed', _closed, 'opened', _opened);
END $$;

CREATE OR REPLACE FUNCTION public.order_cancellations_notify_staff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM public.staff_case_notify('cancellation:' || NEW.id::text, ARRAY['owner', 'admin'],
      (SELECT 'Help request: the ' || NEW.requested_by_role || ' asked PullBid Live to step in on order '
              || COALESCE(o.order_number, left(o.id::text, 8)) || ' "' || left(o.title, 80) || '".' FROM public.orders o WHERE o.id = NEW.order_id),
      '/admin?tab=orders&filter=requests', array_remove(ARRAY[auth.uid()], NULL));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.escalate_order_return(_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _r public.order_returns; _o public.orders;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to ask for help' USING ERRCODE='42501'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR _me NOT IN (_r.buyer_id,_r.seller_id) THEN RAISE EXCEPTION 'Only the buyer or seller can ask for help' USING ERRCODE='42501'; END IF;
  IF _r.status IN ('refunded','cancelled') THEN RETURN false; END IF;
  IF _r.staff_requested THEN RETURN true; END IF;
  UPDATE public.order_returns SET staff_requested=true,staff_requested_at=now(),status=CASE WHEN status='declined' THEN 'requested' ELSE status END WHERE id=_id;
  SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
  PERFORM public.staff_case_notify('return:'||_id::text,ARRAY['owner','admin'],'Return help requested for order '||COALESCE(_o.order_number,left(_o.id::text,8))||' "'||left(_o.title,80)||'".','/admin?tab=orders&filter=returns',ARRAY[_me]);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.staff_case_notify(text, text[], text, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_case_clear(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_case_push_claim(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_case_clear_on_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_case_push_claim(integer) TO service_role;
