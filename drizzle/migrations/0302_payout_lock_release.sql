-- Audited staff release of a payout lock that no longer holds money. Adds two functions; replaces nothing and changes no
-- record by itself. A lock on a paid, unrefunded order is never released here: its refund, dispute or hold decides it.
CREATE FUNCTION public.payout_lock_holds_money(_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = _order_id AND o.payment_status = 'paid' AND COALESCE(o.refunded_amount, 0) = 0)
$$;
REVOKE ALL ON FUNCTION public.payout_lock_holds_money(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.staff_release_payout_lock(_lock uuid, _reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _me uuid := auth.uid(); _l public.payout_locks;
BEGIN
  IF _me IS NULL OR NOT (public.has_role(_me, 'admin'::public.app_role) OR public.has_role(_me, 'owner'::public.app_role)) THEN
    RAISE EXCEPTION 'Only an owner or administrator can release a payout lock' USING ERRCODE = '42501';
  END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your personal access code first' USING ERRCODE = '42501'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 OR length(_reason) > 500 THEN RAISE EXCEPTION 'Add a short reason for releasing this lock' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _l FROM public.payout_locks WHERE id = _lock FOR UPDATE;
  IF NOT FOUND OR _l.released_at IS NOT NULL THEN RETURN false; END IF;
  IF _me = _l.user_id OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = _l.order_id AND _me IN (o.buyer_id, o.seller_id)) THEN
    RAISE EXCEPTION 'A staff member cannot release a lock on an order they bought or sold' USING ERRCODE = '42501';
  END IF;
  IF public.payout_lock_holds_money(_l.order_id) THEN
    RAISE EXCEPTION 'This lock still holds money for an open order; decide its refund, dispute or hold instead' USING ERRCODE = '22023';
  END IF;
  UPDATE public.payout_locks SET released_at = now() WHERE id = _lock;
  INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, subject_user_id, reason, before_state, after_state)
  VALUES (_me, 'payout_lock_released', 'payout_locks', _lock, _l.user_id, btrim(_reason), to_jsonb(_l),
          jsonb_build_object('order_id', _l.order_id, 'amount_cents', _l.amount_cents, 'lock_reason', _l.reason));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.staff_release_payout_lock(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_release_payout_lock(uuid, text) TO authenticated;
