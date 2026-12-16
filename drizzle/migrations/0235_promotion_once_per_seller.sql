-- Seller launch promotion: once per seller, enforced by the database (Owner request Dec 12 2026).
-- Adds rules only; changes no commission, activates nothing, touches no order.

CREATE UNIQUE INDEX IF NOT EXISTS promotion_enrollments_one_per_seller
  ON public.promotion_enrollments (program, user_id) WHERE user_id IS NOT NULL;

-- Refuses an enrollment that belongs to a seller who already has one in the same promotion:
-- same account, an account linked to one, or any shared protected identity key (phone, email, payout).
-- Every status counts, including revoked and completed, exactly like the staff enrollment check.
CREATE OR REPLACE FUNCTION public.promotion_enrollments_once_per_seller()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_other uuid;
BEGIN
  -- One enrollment decision at a time per promotion, so two simultaneous enrollments cannot both pass.
  PERFORM pg_advisory_xact_lock(hashtextextended('promotion_enrollments:' || NEW.program, 0));
  SELECT e.id INTO v_other
    FROM public.promotion_enrollments e
   WHERE e.program = NEW.program AND e.id <> NEW.id
     AND ( (NEW.user_id IS NOT NULL AND (e.user_id = NEW.user_id OR NEW.user_id = ANY(e.linked_user_ids)))
        OR (e.user_id IS NOT NULL AND e.user_id = ANY(NEW.linked_user_ids))
        OR e.linked_user_ids && NEW.linked_user_ids
        OR e.identity_keys && NEW.identity_keys )
   LIMIT 1;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'promotion already given to this seller (enrollment %)', v_other USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.promotion_enrollments_once_per_seller() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS promotion_enrollments_once_per_seller_ins ON public.promotion_enrollments;
CREATE TRIGGER promotion_enrollments_once_per_seller_ins
  BEFORE INSERT ON public.promotion_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_once_per_seller();
DROP TRIGGER IF EXISTS promotion_enrollments_once_per_seller_upd ON public.promotion_enrollments;
CREATE TRIGGER promotion_enrollments_once_per_seller_upd
  BEFORE UPDATE OF program, user_id, linked_user_ids, identity_keys ON public.promotion_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_once_per_seller();

-- A promotion that has started can never be started again: its window is fixed, it cannot return to
-- "eligible", cannot be handed to another seller and cannot be deleted (which would allow a fresh one).
CREATE OR REPLACE FUNCTION public.promotion_enrollments_no_restart()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.activated_at IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a promotion that has started cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF NEW.activated_at IS DISTINCT FROM OLD.activated_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'the promotion window cannot change once it has started' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'eligible' THEN
    RAISE EXCEPTION 'a promotion that has started cannot become eligible again' USING ERRCODE = '23514';
  END IF;
  IF NEW.program IS DISTINCT FROM OLD.program OR (NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a promotion that has started cannot be moved to another seller or program' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.promotion_enrollments_no_restart() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS promotion_enrollments_no_restart_upd ON public.promotion_enrollments;
CREATE TRIGGER promotion_enrollments_no_restart_upd
  BEFORE UPDATE ON public.promotion_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_no_restart();
DROP TRIGGER IF EXISTS promotion_enrollments_no_restart_del ON public.promotion_enrollments;
CREATE TRIGGER promotion_enrollments_no_restart_del
  BEFORE DELETE ON public.promotion_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_no_restart();