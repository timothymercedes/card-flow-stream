-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Late payment protection (owner rule, Dec 8 2026). A payment that succeeds after its hold expired or was
-- released, for an order that no longer exists, or twice for the same order, is never just refused: it becomes
-- a recovery case that the server refunds, the buyer is told, and every step is kept. One case per payment, so
-- a repeated payment notice can never start a second refund.
CREATE TABLE public.payment_recovery_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'live', 'unknown')),
  payment_intent_id text NOT NULL CHECK (length(payment_intent_id) BETWEEN 3 AND 255),
  kind text NOT NULL CHECK (kind IN ('late_after_release', 'hold_lost', 'order_missing', 'duplicate_charge')),
  status text NOT NULL DEFAULT 'refund_required' CHECK (status IN ('refund_required', 'refund_requested', 'refunded', 'honored', 'needs_staff')),
  buyer_id uuid NOT NULL, seller_id uuid, order_id uuid, listing_id uuid, vault_offer_id uuid, offer_id uuid,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), currency text NOT NULL DEFAULT 'usd',
  refund_id text, refunded_cents bigint, detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolution_note text,
  UNIQUE (environment, payment_intent_id),
  CHECK (status <> 'refunded' OR (refund_id IS NOT NULL AND refunded_cents = amount_cents))
);
CREATE INDEX payment_recovery_cases_open ON public.payment_recovery_cases(created_at) WHERE status IN ('refund_required', 'refund_requested', 'needs_staff');
CREATE INDEX payment_recovery_cases_buyer ON public.payment_recovery_cases(buyer_id);
CREATE TABLE public.payment_recovery_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, case_id uuid NOT NULL REFERENCES public.payment_recovery_cases(id),
  from_status text, to_status text NOT NULL, refund_id text, note text, created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.payment_recovery_cases, public.payment_recovery_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_recovery_cases, public.payment_recovery_events TO authenticated;
GRANT ALL ON public.payment_recovery_cases, public.payment_recovery_events TO service_role;
ALTER TABLE public.payment_recovery_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_recovery_events ENABLE ROW LEVEL SECURITY;
-- The buyer sees their own case; the seller does not (it is the buyer's money); staff see all.
CREATE POLICY "Buyer or staff reads recovery cases" ON public.payment_recovery_cases FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'owner'::public.app_role));
CREATE POLICY "Buyer or staff reads recovery steps" ON public.payment_recovery_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.payment_recovery_cases c WHERE c.id = case_id));

-- Cases and their steps are permanent: never deleted, and a step is never rewritten.
CREATE FUNCTION public.payment_recovery_block_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'payment_recovery_events' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Payment recovery records are permanent' USING ERRCODE = '42501';
  END IF;
  IF NEW.environment <> OLD.environment OR NEW.payment_intent_id <> OLD.payment_intent_id OR NEW.buyer_id <> OLD.buyer_id
     OR NEW.amount_cents <> OLD.amount_cents OR NEW.kind <> OLD.kind OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'The payment a recovery case is about cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_payment_recovery_block_change BEFORE UPDATE OR DELETE ON public.payment_recovery_cases FOR EACH ROW EXECUTE FUNCTION public.payment_recovery_block_change();
CREATE TRIGGER a_payment_recovery_block_change BEFORE UPDATE OR DELETE ON public.payment_recovery_events FOR EACH ROW EXECUTE FUNCTION public.payment_recovery_block_change();

CREATE FUNCTION public.payment_recovery_notify(_user uuid, _body text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.notify_user(_user_id => _user, _type => 'order', _category => 'orders', _body => _body, _link => '/orders');
EXCEPTION WHEN OTHERS THEN NULL;                               -- a failed notice never undoes the record
END $$;

-- Opens the case for a payment, once. A second call for the same payment returns the first case unchanged.
CREATE FUNCTION public.record_payment_recovery(_environment text, _payment_intent_id text, _kind text, _buyer_id uuid, _amount_cents bigint,
  _seller_id uuid DEFAULT NULL, _order_id uuid DEFAULT NULL, _listing_id uuid DEFAULT NULL, _vault_offer_id uuid DEFAULT NULL, _offer_id uuid DEFAULT NULL,
  _detail jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.payment_recovery_cases; made boolean := false;
BEGIN
  INSERT INTO public.payment_recovery_cases(environment, payment_intent_id, kind, buyer_id, amount_cents, seller_id, order_id, listing_id, vault_offer_id, offer_id, detail)
  VALUES (_environment, _payment_intent_id, _kind, _buyer_id, _amount_cents, _seller_id, _order_id, _listing_id, _vault_offer_id, _offer_id, coalesce(_detail, '{}'::jsonb))
  ON CONFLICT (environment, payment_intent_id) DO NOTHING RETURNING * INTO c;
  IF FOUND THEN
    made := true;
    INSERT INTO public.payment_recovery_events(case_id, from_status, to_status, note) VALUES (c.id, NULL, c.status, c.kind);
    PERFORM public.payment_recovery_notify(c.buyer_id, CASE c.kind
      WHEN 'duplicate_charge' THEN 'We found a second payment of $' || to_char(c.amount_cents / 100.0, 'FM999999990.00') || ' for an order you had already paid. The extra payment is being refunded in full.'
      ELSE 'Your payment of $' || to_char(c.amount_cents / 100.0, 'FM999999990.00') || ' arrived after the item was no longer held for you, so the purchase could not be completed. Your payment is being refunded in full.' END);
  ELSE
    SELECT * INTO c FROM public.payment_recovery_cases WHERE environment = _environment AND payment_intent_id = _payment_intent_id;
  END IF;
  RETURN jsonb_build_object('case_id', c.id, 'created', made, 'status', c.status, 'amount_cents', c.amount_cents);
END $$;

-- Moves a case forward. "refunded" is accepted only with the payment provider's refund reference for the full amount.
CREATE FUNCTION public.advance_payment_recovery(_case_id uuid, _to text, _refund_id text DEFAULT NULL, _refunded_cents bigint DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.payment_recovery_cases;
BEGIN
  SELECT * INTO c FROM public.payment_recovery_cases WHERE id = _case_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF c.status = _to AND (_to <> 'refunded' OR c.refund_id = _refund_id) THEN RETURN jsonb_build_object('ok', true, 'status', c.status, 'repeated', true); END IF;
  IF c.status IN ('refunded', 'honored') THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_resolved', 'status', c.status); END IF;
  IF _to NOT IN ('refund_required', 'refund_requested', 'refunded', 'honored', 'needs_staff') THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_status'); END IF;
  IF _to = 'refunded' AND (_refund_id IS NULL OR _refunded_cents IS DISTINCT FROM c.amount_cents) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'refund_not_confirmed_in_full');
  END IF;
  IF _to = 'honored' AND (c.order_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = c.order_id AND o.payment_status = 'paid' AND o.buyer_id = c.buyer_id)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_valid_paid_order');
  END IF;
  IF _to IN ('needs_staff', 'honored') AND length(coalesce(trim(_note), '')) < 10 THEN RETURN jsonb_build_object('ok', false, 'reason', 'note_required'); END IF;
  UPDATE public.payment_recovery_cases SET status = _to, refund_id = coalesce(_refund_id, refund_id),
    refunded_cents = CASE WHEN _to = 'refunded' THEN _refunded_cents ELSE refunded_cents END, updated_at = now(),
    resolved_at = CASE WHEN _to IN ('refunded', 'honored') THEN now() ELSE NULL END, resolution_note = coalesce(_note, resolution_note) WHERE id = c.id;
  INSERT INTO public.payment_recovery_events(case_id, from_status, to_status, refund_id, note) VALUES (c.id, c.status, _to, _refund_id, _note);
  IF _to = 'refunded' THEN
    PERFORM public.payment_recovery_notify(c.buyer_id, 'Your refund of $' || to_char(c.amount_cents / 100.0, 'FM999999990.00') || ' has been issued in full. Your bank decides when it appears on your statement.');
  ELSIF _to = 'needs_staff' THEN
    PERFORM public.payment_recovery_notify(c.buyer_id, 'Your refund of $' || to_char(c.amount_cents / 100.0, 'FM999999990.00') || ' needs a manual check by our team. You do not need to do anything; we will confirm when it is complete.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', _to);
END $$;
REVOKE ALL ON FUNCTION public.payment_recovery_block_change(), public.payment_recovery_notify(uuid, text),
  public.record_payment_recovery(text, text, text, uuid, bigint, uuid, uuid, uuid, uuid, uuid, jsonb),
  public.advance_payment_recovery(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_recovery(text, text, text, uuid, bigint, uuid, uuid, uuid, uuid, uuid, jsonb),
  public.advance_payment_recovery(uuid, text, text, bigint, text) TO service_role;
