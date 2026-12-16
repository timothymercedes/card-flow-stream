-- Dec 16 2026: nobody decides a dispute they are a party to (staff who also buy or sell included).
-- Adds one check to the two decision registers. Replaces no existing step and removes nothing.
CREATE OR REPLACE FUNCTION public.dispute_decision_no_party() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE who uuid := coalesce(nullif(to_jsonb(NEW)->>'decided_by', '')::uuid, nullif(to_jsonb(NEW)->>'reviewer_id', '')::uuid); b uuid; s uuid;
BEGIN
  SELECT buyer_id, seller_id INTO b, s FROM public.disputes WHERE id = NEW.dispute_id;
  IF who IS NOT NULL AND (who = b OR who = s) THEN
    RAISE EXCEPTION 'You are the buyer or seller in this dispute, so another authorized reviewer must decide it.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.dispute_decision_no_party() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_dispute_decision_no_party ON public.dispute_initial_decisions;
CREATE TRIGGER a_dispute_decision_no_party BEFORE INSERT ON public.dispute_initial_decisions FOR EACH ROW EXECUTE FUNCTION public.dispute_decision_no_party();
DROP TRIGGER IF EXISTS a_dispute_decision_no_party ON public.dispute_appeal_decisions;
CREATE TRIGGER a_dispute_decision_no_party BEFORE INSERT ON public.dispute_appeal_decisions FOR EACH ROW EXECUTE FUNCTION public.dispute_decision_no_party();
