CREATE OR REPLACE FUNCTION public.offers_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _seller uuid; _secs numeric; _h int;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'A new offer always starts as pending' USING ERRCODE = '42501';
    END IF;
    SELECT l.seller_id INTO _seller FROM public.listings l WHERE l.id = NEW.listing_id;
    IF _seller IS NULL OR NEW.seller_id IS DISTINCT FROM _seller THEN
      RAISE EXCEPTION 'An offer must be addressed to the seller of that listing' USING ERRCODE = '42501';
    END IF;
    IF NEW.buyer_id = _seller THEN
      RAISE EXCEPTION 'You cannot make an offer on your own listing' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now();
    _secs := extract(epoch FROM (NEW.expires_at - now()));
    IF _secs IS NULL OR _secs <= 0 OR _secs > 24 * 3600 + 1800 THEN
      RAISE EXCEPTION 'An offer must expire in 1, 2, 6, 12 or 24 hours' USING ERRCODE = '42501';
    END IF;
    SELECT h INTO _h FROM unnest(ARRAY[1, 2, 6, 12, 24]) AS h ORDER BY abs(_secs - h * 3600), h LIMIT 1;
    NEW.expires_at := now() + make_interval(hours => _h);
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
     OR NOT (NEW.status = OLD.status OR (OLD.status = 'pending' AND NEW.status = 'rejected')) THEN
    RAISE EXCEPTION 'Offers can only be declined here; amounts and outcomes are set by PullBid Live' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.offers_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
CREATE TRIGGER a_offers_browser_guard BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.offers_browser_guard();

CREATE OR REPLACE FUNCTION public.listing_bids_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Bids are placed with the Bid button; bid records cannot be written directly' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.listing_bids_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_listing_bids_browser_guard ON public.listing_bids;
CREATE TRIGGER a_listing_bids_browser_guard BEFORE INSERT OR UPDATE ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_bids_browser_guard();

CREATE OR REPLACE FUNCTION public.stream_tips_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Tips are recorded when they are paid; tip records cannot be written directly' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stream_tips_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_stream_tips_browser_guard ON public.stream_tips;
CREATE TRIGGER a_stream_tips_browser_guard BEFORE INSERT OR UPDATE ON public.stream_tips FOR EACH ROW EXECUTE FUNCTION public.stream_tips_browser_guard();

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

CREATE OR REPLACE FUNCTION public.order_cancellations_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _me uuid := auth.uid(); _buyer uuid; _seller uuid; _ostatus text; _staff boolean; _party boolean; _m jsonb; _old int; _new int;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT o.buyer_id, o.seller_id, o.status INTO _buyer, _seller, _ostatus FROM public.orders o WHERE o.id = NEW.order_id;
  _party := _me IN (_buyer, _seller);
  _staff := public.has_role(_me, 'owner'::public.app_role) OR public.has_role(_me, 'admin'::public.app_role);
  IF jsonb_typeof(NEW.messages) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Messages must be a list' USING ERRCODE = '42501'; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT coalesce(_party, false) OR NEW.requested_by IS DISTINCT FROM _me THEN
      RAISE EXCEPTION 'Only the buyer or seller of this order can ask to cancel it' USING ERRCODE = '42501';
    END IF;
    IF (NEW.requested_by_role IS DISTINCT FROM (CASE WHEN _me = _buyer THEN 'buyer' ELSE 'seller' END)) THEN
      RAISE EXCEPTION 'A cancellation request is made in your own role on the order' USING ERRCODE = '42501';
    END IF;
    IF NOT (NEW.status = 'pending' OR (NEW.status = 'cancelled' AND _me = _seller AND _ostatus = 'cancelled')) THEN
      RAISE EXCEPTION 'A new cancellation request starts waiting for an answer' USING ERRCODE = '42501';
    END IF;
    IF NEW.admin_requested OR NEW.admin_id IS NOT NULL OR NEW.admin_note IS NOT NULL THEN
      RAISE EXCEPTION 'Staff fields are set by PullBid Live' USING ERRCODE = '42501';
    END IF;
    IF jsonb_array_length(NEW.messages) > 1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.messages) m WHERE m ->> 'user_id' IS DISTINCT FROM _me::text) THEN
      RAISE EXCEPTION 'You can only add your own message' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now(); NEW.updated_at := now();
    NEW.resolved_at := CASE WHEN NEW.status = 'cancelled' THEN now() ELSE NULL END;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.requested_by_role IS DISTINCT FROM OLD.requested_by_role OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'The order, requester and reason of a cancellation request cannot be changed' USING ERRCODE = '42501';
  END IF;
  -- Messages only grow, and only with the signed-in person's own messages.
  _old := jsonb_array_length(OLD.messages); _new := jsonb_array_length(NEW.messages);
  IF _new < _old OR (_old > 0 AND (SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(NEW.messages) WITH ORDINALITY x(e, i) WHERE i <= _old) IS DISTINCT FROM OLD.messages) THEN
    RAISE EXCEPTION 'Earlier messages cannot be edited or removed' USING ERRCODE = '42501';
  END IF;
  FOR _m IN SELECT e FROM jsonb_array_elements(NEW.messages) WITH ORDINALITY x(e, i) WHERE i > _old LOOP
    IF _m ->> 'user_id' IS DISTINCT FROM _me::text THEN RAISE EXCEPTION 'You can only add your own message' USING ERRCODE = '42501'; END IF;
  END LOOP;
  IF OLD.status IN ('accepted', 'declined', 'cancelled', 'resolved') THEN
    IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
      RAISE EXCEPTION 'A finished cancellation request cannot be changed or reopened' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF coalesce(_party, false) THEN
    IF NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.admin_note IS DISTINCT FROM OLD.admin_note THEN
      RAISE EXCEPTION 'Staff fields are set by PullBid Live' USING ERRCODE = '42501';
    END IF;
    IF OLD.admin_requested AND NOT NEW.admin_requested THEN
      RAISE EXCEPTION 'A request for PullBid Live to step in cannot be taken back here' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'escalated' AND OLD.status = 'pending' AND NEW.admin_requested THEN
        NULL; -- either person may ask PullBid Live to step in
      ELSIF NEW.status = 'cancelled' AND OLD.status = 'pending' AND _me = OLD.requested_by THEN
        NULL; -- withdrawing your own request
      ELSIF NEW.status = 'declined' AND OLD.status = 'pending' AND _me <> OLD.requested_by THEN
        NULL; -- answering the other person's request
      ELSIF NEW.status = 'accepted' AND OLD.status = 'pending' AND _me <> OLD.requested_by AND _ostatus = 'cancelled' THEN
        NULL; -- accepted only once the order really has been cancelled by the existing cancel step
      ELSE
        RAISE EXCEPTION 'That answer to a cancellation request is not available to you' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.admin_requested AND NOT OLD.admin_requested THEN
      RAISE EXCEPTION 'Asking PullBid Live to step in also marks the request as escalated' USING ERRCODE = '42501';
    END IF;
  ELSIF _staff THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('accepted', 'declined', 'resolved') THEN
      RAISE EXCEPTION 'Staff decide a request as accepted, declined or resolved' USING ERRCODE = '42501';
    END IF;
    IF NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.admin_note IS DISTINCT FROM OLD.admin_note OR NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.admin_id := _me; -- a staff decision always carries the account that made it
    END IF;
  ELSE
    RAISE EXCEPTION 'Only the buyer, the seller or PullBid Live staff can change this request' USING ERRCODE = '42501';
  END IF;
  NEW.resolved_at := CASE WHEN NEW.status IN ('accepted', 'declined', 'cancelled', 'resolved') THEN now() ELSE OLD.resolved_at END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.order_cancellations_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_order_cancellations_browser_guard ON public.order_cancellations;
CREATE TRIGGER a_order_cancellations_browser_guard BEFORE INSERT OR UPDATE ON public.order_cancellations FOR EACH ROW EXECUTE FUNCTION public.order_cancellations_browser_guard();

CREATE OR REPLACE FUNCTION public.receipts_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Receipts are written by PullBid Live after a verified sale and cannot be created, changed or removed here' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.receipts_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_receipts_browser_guard ON public.receipts;
CREATE TRIGGER a_receipts_browser_guard BEFORE INSERT OR UPDATE OR DELETE ON public.receipts FOR EACH ROW EXECUTE FUNCTION public.receipts_browser_guard();