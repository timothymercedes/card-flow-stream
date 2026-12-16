-- Dispute periods (Owner, Dec 12 2026): the seller has 48 hours to respond; then both sides have 48 hours for evidence
-- (starting at the seller's response, or when the seller's 48 hours run out); only then can the first decision be recorded.
-- Kept in its own table so the protected dispute record and its history rules are untouched. Disputes opened before this
-- (no row here) and bank chargebacks are not affected. Appeals keep their own evidence and are not limited by this.
CREATE TABLE IF NOT EXISTS public.dispute_response_windows (
  dispute_id uuid PRIMARY KEY REFERENCES public.disputes(id) ON DELETE RESTRICT,
  seller_response_due_at timestamptz NOT NULL,
  seller_responded_at timestamptz,
  evidence_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dispute_response_windows ENABLE ROW LEVEL SECURITY;
CREATE POLICY dispute_windows_parties ON public.dispute_response_windows FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.disputes d WHERE d.id = dispute_id AND (auth.uid() IN (d.buyer_id, d.seller_id, d.reporter_id, d.reported_user_id)))
  OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
);
GRANT SELECT ON public.dispute_response_windows TO authenticated;
GRANT ALL ON public.dispute_response_windows TO service_role;

CREATE OR REPLACE FUNCTION public.dispute_evidence_closes_at(_dispute uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(evidence_due_at, seller_response_due_at + interval '48 hours') FROM public.dispute_response_windows WHERE dispute_id = _dispute;
$$;
GRANT EXECUTE ON FUNCTION public.dispute_evidence_closes_at(uuid) TO authenticated, service_role;

-- A new order dispute starts the seller's 48 hours. A failure here never blocks the dispute itself.
CREATE OR REPLACE FUNCTION public.dispute_window_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.order_id IS NULL OR NEW.stripe_dispute_id IS NOT NULL THEN RETURN NEW; END IF;
  BEGIN
    INSERT INTO public.dispute_response_windows (dispute_id, seller_response_due_at) VALUES (NEW.id, now() + interval '48 hours') ON CONFLICT DO NOTHING;
    IF COALESCE(NEW.seller_id, NEW.reported_user_id) IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, body, link)
      VALUES (COALESCE(NEW.seller_id, NEW.reported_user_id), 'order', 'A buyer opened a dispute on one of your orders. You have 48 hours to respond; after that both sides have 48 hours to add evidence.', '/disputes');
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'dispute window not opened: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_dispute_window_open ON public.disputes;
CREATE TRIGGER zz_dispute_window_open AFTER INSERT ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.dispute_window_open();

-- Messages and evidence from the two parties: the seller's first one inside the 48 hours starts the evidence period;
-- once the evidence period has ended, neither party can add more (staff still can; a reopened case is open again).
CREATE OR REPLACE FUNCTION public.dispute_window_on_party_input() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w public.dispute_response_windows%ROWTYPE; _uid uuid := auth.uid(); _seller uuid := COALESCE(NEW.seller_id, NEW.reported_user_id); _buyer uuid := COALESCE(NEW.buyer_id, NEW.reporter_id);
BEGIN
  IF NEW.messages IS NOT DISTINCT FROM OLD.messages AND NEW.evidence_urls IS NOT DISTINCT FROM OLD.evidence_urls THEN RETURN NEW; END IF;
  IF _uid IS NULL OR _uid NOT IN (_seller, _buyer) OR public.has_role(_uid, 'admin') OR public.has_role(_uid, 'owner') THEN RETURN NEW; END IF;
  SELECT * INTO w FROM public.dispute_response_windows WHERE dispute_id = NEW.id FOR UPDATE;
  IF NOT FOUND OR NEW.is_reopened THEN RETURN NEW; END IF;
  IF now() > COALESCE(w.evidence_due_at, w.seller_response_due_at + interval '48 hours') THEN
    RAISE EXCEPTION 'The evidence period for this dispute has ended.' USING ERRCODE = '42501';
  END IF;
  IF _uid = _seller AND w.seller_responded_at IS NULL AND now() <= w.seller_response_due_at THEN
    UPDATE public.dispute_response_windows SET seller_responded_at = now(), evidence_due_at = now() + interval '48 hours' WHERE dispute_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_dispute_window_on_party_input ON public.disputes;
CREATE TRIGGER a_dispute_window_on_party_input BEFORE UPDATE ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.dispute_window_on_party_input();

-- The first decision waits until both sides have had their time.
CREATE OR REPLACE FUNCTION public.dispute_window_gate_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _closes timestamptz := public.dispute_evidence_closes_at(NEW.dispute_id);
BEGIN
  IF _closes IS NOT NULL AND now() < _closes THEN
    RAISE EXCEPTION 'Both sides can still add evidence until %. The decision can be recorded after that.', to_char(_closes AT TIME ZONE 'America/New_York', 'Mon DD HH12:MI AM') || ' ET' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_dispute_window_gate_decision ON public.dispute_initial_decisions;
CREATE TRIGGER a_dispute_window_gate_decision BEFORE INSERT ON public.dispute_initial_decisions FOR EACH ROW EXECUTE FUNCTION public.dispute_window_gate_decision();
