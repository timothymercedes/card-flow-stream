-- Founder Program corrections found in rehearsal (applied after schema.sql).
-- 1. The shared "keep records" guard read columns that exist only on one table, so every referral activity update failed
--    (the order hook swallowed it, so orders were unaffected, but no sale was recorded). One guard per table instead.
CREATE OR REPLACE FUNCTION public.founder_keep_records() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% records are never deleted', TG_TABLE_NAME USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION public.founder_keep_founder() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'a founder is never deleted' USING ERRCODE = '23514'; END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.founder_no IS DISTINCT FROM OLD.founder_no OR NEW.tier IS DISTINCT FROM OLD.tier
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at OR NEW.referral_code IS DISTINCT FROM OLD.referral_code THEN
    RAISE EXCEPTION 'a founder number, tier, join time and code never change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION public.founder_keep_referral() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'a referral is never deleted' USING ERRCODE = '23514'; END IF;
  IF NEW.referred_user_id IS DISTINCT FROM OLD.referred_user_id OR NEW.founder_id IS DISTINCT FROM OLD.founder_id OR NEW.attributed_at IS DISTINCT FROM OLD.attributed_at
     OR (OLD.buyer_expired_at IS NOT NULL AND NEW.buyer_expired_at IS DISTINCT FROM OLD.buyer_expired_at)
     OR (OLD.seller_expired_at IS NOT NULL AND NEW.seller_expired_at IS DISTINCT FROM OLD.seller_expired_at)
     OR (OLD.status <> 'active' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'a referral is never reassigned, and an expiry or a void is permanent' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION public.founder_keep_sale() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'a recorded sale is never deleted' USING ERRCODE = '23514'; END IF;
  IF NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.paid_at IS DISTINCT FROM OLD.paid_at OR NEW.month IS DISTINCT FROM OLD.month
     OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.buyer_founder_id IS DISTINCT FROM OLD.buyer_founder_id OR NEW.seller_founder_id IS DISTINCT FROM OLD.seller_founder_id
     OR NEW.commission_at_payment_cents IS DISTINCT FROM OLD.commission_at_payment_cents THEN
    RAISE EXCEPTION 'what was recorded at payment never changes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER founders_keep ON public.founders;
DROP TRIGGER founder_referrals_keep ON public.founder_referrals;
DROP TRIGGER founder_sale_allocations_keep ON public.founder_sale_allocations;
CREATE TRIGGER founders_keep BEFORE UPDATE OR DELETE ON public.founders FOR EACH ROW EXECUTE FUNCTION public.founder_keep_founder();
CREATE TRIGGER founder_referrals_keep BEFORE UPDATE OR DELETE ON public.founder_referrals FOR EACH ROW EXECUTE FUNCTION public.founder_keep_referral();
CREATE TRIGGER founder_sale_allocations_keep BEFORE UPDATE OR DELETE ON public.founder_sale_allocations FOR EACH ROW EXECUTE FUNCTION public.founder_keep_sale();
REVOKE ALL ON FUNCTION public.founder_keep_founder() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.founder_keep_referral() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.founder_keep_sale() FROM PUBLIC, anon, authenticated;
