-- First-time seller offer: let a new enrollment take the rate in force (Owner, Dec 22 2026).
-- The check from migration 0236 refused every rate but 3%, so once the seller tiers made 5% the rate for new
-- enrollments (0281) no seller could be enrolled at all. This replaces that one check and nothing else:
--   * a NEW enrollment must carry exactly the rate in force (the column default) and the $3,000 limit;
--   * an EXISTING enrollment can never have its rate or limit changed, whatever rate it was given;
--   * the 14-day, restart and eligibility rules are word for word as before.
-- Changes no row. Undo: rollback.sql.
CREATE OR REPLACE FUNCTION public.promotion_enrollments_activation_gate()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $fn$
DECLARE v_reasons text[]; v_rate int;
BEGIN
  IF NEW.program <> 'intro_3pct' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    -- A new enrollment takes the rate in force, which is the column's own default (5% since the seller tiers; 3% again
    -- only if the tiers are switched off). No other rate can be given, by anyone.
    SELECT pg_get_expr(d.adbin, d.adrelid)::int INTO v_rate FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid = 'public.promotion_enrollments'::regclass AND a.attname = 'rate_bps';
    IF v_rate IS NULL OR NEW.rate_bps IS DISTINCT FROM v_rate OR NEW.cap_cents <> 300000 THEN
      RAISE EXCEPTION 'the promotion rate and limit are fixed' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.rate_bps IS DISTINCT FROM OLD.rate_bps OR NEW.cap_cents IS DISTINCT FROM OLD.cap_cents THEN
    -- An enrollment keeps the rate and limit it was given for good.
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
