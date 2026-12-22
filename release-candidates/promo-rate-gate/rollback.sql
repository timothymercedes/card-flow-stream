-- Puts back the earlier enrollment check exactly (migration 0236). Removes no record. With the 5% default still in
-- place this makes new enrollments impossible again, so use it only together with the tier switch-off (default 3%).
CREATE OR REPLACE FUNCTION public.promotion_enrollments_activation_gate()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $fn$
DECLARE v_reasons text[];
BEGIN
  IF NEW.program <> 'intro_3pct' THEN RETURN NEW; END IF;
  IF NEW.rate_bps <> 300 OR NEW.cap_cents <> 300000 THEN
    RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND TG_OP = 'UPDATE' AND OLD.status NOT IN ('eligible', 'active', 'completed') THEN
    RAISE EXCEPTION 'a revoked or expired promotion cannot be restarted' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status = 'eligible') THEN
    IF NEW.activated_at IS NULL OR NEW.expires_at IS DISTINCT FROM NEW.activated_at + interval '336 hours' THEN
      RAISE EXCEPTION 'the promotion lasts exactly 14 days from its start' USING ERRCODE = '23514';
    END IF;
    v_reasons := public.intro_promo_eligibility(NEW.user_id, NEW.linked_user_ids);
    IF cardinality(v_reasons) > 0 THEN
      RAISE EXCEPTION 'promotion cannot start: %', array_to_string(v_reasons, ',') USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $fn$;
