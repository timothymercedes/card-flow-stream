-- REVIEW CANDIDATE ONLY. The complete negotiation history of every Marketplace and Vault offer, for both parties.
-- Each step (offer, counter, counter-back, acceptance, decline, withdrawal, expiry, release, payment) is written by
-- the database itself at the moment it happens, so nothing depends on a screen remembering to record it.
-- Entries are permanent: they cannot be edited or removed, and only the two people in the offer can read them.
CREATE TABLE public.offer_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_kind text NOT NULL CHECK (offer_kind IN ('listing', 'vault')),
  offer_id uuid NOT NULL,
  buyer_id uuid NOT NULL, seller_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('offered', 'seller_countered', 'buyer_countered', 'accepted', 'declined', 'withdrawn', 'expired', 'released', 'paid')),
  by_role text NOT NULL CHECK (by_role IN ('buyer', 'seller', 'system')),
  amount_cents bigint,                       -- the amount on the table after this step
  previous_cents bigint,                     -- the amount it replaced, when a counter supersedes an offer
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX offer_history_offer ON public.offer_history (offer_kind, offer_id, id);
REVOKE ALL ON public.offer_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.offer_history TO authenticated;
GRANT SELECT, INSERT ON public.offer_history TO service_role;
ALTER TABLE public.offer_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offer participants read their negotiation history" ON public.offer_history FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()) OR seller_id = (SELECT auth.uid()));
CREATE FUNCTION public.offer_history_block_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'offer history is permanent' USING ERRCODE = '42501'; END $$;
CREATE TRIGGER trg_offer_history_permanent BEFORE UPDATE OR DELETE ON public.offer_history FOR EACH ROW EXECUTE FUNCTION public.offer_history_block_change();

CREATE FUNCTION public.offer_history_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); ev text; amt bigint; prev bigint; b uuid; s uuid; who text;
BEGIN
  IF TG_TABLE_NAME = 'offers' THEN
    b := NEW.buyer_id; s := NEW.seller_id; amt := round(NEW.amount * 100);
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_amount IS DISTINCT FROM OLD.counter_amount THEN
      ev := CASE NEW.status WHEN 'countered' THEN 'seller_countered' WHEN 'accepted' THEN 'accepted' WHEN 'rejected' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END END;
      IF NEW.status = 'countered' THEN amt := round(NEW.counter_amount * 100); prev := round(OLD.amount * 100);
      ELSIF NEW.amount IS DISTINCT FROM OLD.amount THEN prev := round(OLD.amount * 100); END IF;
    END IF;
  ELSE
    b := NEW.buyer_id; s := NEW.owner_id; amt := NEW.amount_cents;
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.paid_at IS NOT NULL AND OLD.paid_at IS NULL THEN ev := 'paid';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_cents IS DISTINCT FROM OLD.counter_cents OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN
      ev := CASE NEW.status WHEN 'countered' THEN CASE WHEN NEW.turn = 'buyer' THEN 'seller_countered' ELSE 'buyer_countered' END
                            WHEN 'accepted' THEN 'accepted' WHEN 'declined' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END END;
      IF NEW.status = 'countered' AND NEW.turn = 'buyer' THEN amt := NEW.counter_cents; prev := OLD.amount_cents;
      ELSIF NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN prev := OLD.amount_cents; END IF;
    END IF;
  END IF;
  IF ev IS NULL THEN RETURN NULL; END IF;
  who := CASE WHEN ev IN ('expired', 'released', 'paid') OR me IS NULL THEN 'system' WHEN me = b THEN 'buyer' WHEN me = s THEN 'seller' ELSE 'system' END;
  INSERT INTO public.offer_history(offer_kind, offer_id, buyer_id, seller_id, event, by_role, amount_cents, previous_cents, expires_at)
  VALUES (CASE WHEN TG_TABLE_NAME = 'offers' THEN 'listing' ELSE 'vault' END, NEW.id, b, s, ev, who, amt, prev,
          CASE WHEN ev IN ('offered', 'seller_countered', 'buyer_countered') THEN NEW.expires_at END);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.offer_history_record(), public.offer_history_block_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_offer_history AFTER INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.offer_history_record();
CREATE TRIGGER zz_offer_history AFTER INSERT OR UPDATE ON public.vault_offers FOR EACH ROW EXECUTE FUNCTION public.offer_history_record();
