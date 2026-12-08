-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 8 of 10: Order cancellation requests. Independent of the other parts.
--
-- What is open on the live site today (read-only check, Dec 8 2026): "participants_update_cancellation" lets
-- the buyer or the seller of an order rewrite every column of its cancellation request — accept their own
-- request, reopen a declined one, change the reason or who asked, write the staff note and staff decision,
-- backdate it, or erase the other person's messages — and "participants_create_cancellation" lets either
-- create a request that is already accepted or already carries a staff decision. Accepted and cancelled
-- requests also feed the seller's Trusted Seller figures.
--
-- After this, from a browser (the cancellation and refund themselves are unchanged: they still run on the
-- server through the existing cancel step, and existing cancellation policies are untouched):
--   creating — a request starts waiting, in the name and true role of the person signed in, with no staff
--              fields. The one exception is the existing seller flow, which records a request as cancelled
--              right after the order really was cancelled; that is allowed only when the order is cancelled.
--   buyer / seller — may add their own message (never edit or remove earlier ones), withdraw their own waiting
--              request, answer the other person's waiting request (accepting only once the order really is
--              cancelled), or ask PullBid Live to step in.
--   staff    — Owner and Admins keep their existing permission to decide a request; the decision is stamped
--              with their own account.
--   nobody   — can change the order, the requester, their role, the reason, the creation time, or a request
--              that is already finished. Decision times are stamped by the database, not sent by a browser.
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
