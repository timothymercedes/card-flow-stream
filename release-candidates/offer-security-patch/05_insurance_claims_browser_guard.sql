-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 5 of 5: Shipping insurance claims. Found in the wider permission review;
-- independent of the other parts and can be approved or declined separately.
--
-- What is open on the live site today (read-only check, Dec 8 2026): "claims_claimant_update_draft" lets the
-- seller who filed a claim rewrite every column of it while it is waiting, including its outcome and the
-- reimbursed amount, and "claims_seller_insert" lets a seller's browser create a claim that already carries an
-- outcome. The claim's outcome drives the order's insurance status and payout hold, and a "paid" outcome adds
-- a reimbursement credit to the seller's balance. No screen writes claims from a browser: filing and deciding
-- both run on the server after its own checks.
-- After this, from a browser:
--   creating — a claim starts as a draft or submitted, with no decision, reimbursement or staff note.
--   changing — the claimant may edit the description and reason while it is waiting and may submit a draft.
--              The order, claimant, claimed amount, outcome, reimbursement, provider reference, staff notes
--              and decision details cannot be changed by a browser, whoever is signed in.
-- Staff decisions keep working unchanged: they are written by the trusted server role, which is not restricted.
CREATE OR REPLACE FUNCTION public.insurance_claims_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _editable text[] := ARRAY['status','description','reason','updated_at'];
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status::text NOT IN ('draft', 'submitted') OR coalesce(NEW.reimbursed_cents, 0) <> 0 OR NEW.reimbursed_at IS NOT NULL
       OR NEW.decided_by IS NOT NULL OR NEW.decided_at IS NOT NULL OR NEW.admin_notes IS NOT NULL THEN
      RAISE EXCEPTION 'A new claim starts undecided; outcomes and reimbursements are set by PullBid Live' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - _editable) IS DISTINCT FROM (to_jsonb(OLD) - _editable)
     OR NOT (NEW.status = OLD.status OR (OLD.status::text = 'draft' AND NEW.status::text = 'submitted')) THEN
    RAISE EXCEPTION 'Claim outcomes, amounts and reimbursements are set by PullBid Live' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.insurance_claims_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_insurance_claims_browser_guard ON public.insurance_claims;
CREATE TRIGGER a_insurance_claims_browser_guard BEFORE INSERT OR UPDATE ON public.insurance_claims FOR EACH ROW EXECUTE FUNCTION public.insurance_claims_browser_guard();
