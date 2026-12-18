-- Seller payouts: every seller may withdraw 100% of a sale 4 hours after the carrier confirms delivery
-- (Owner decision, Dec 18 2026). The 10% / 30% / 70% / 95% steps end. Everything else stays:
-- the 4-hour wait, holds (dispute, delivery problem, review), freezes, the reduced share for accounts
-- with high refund/dispute/late rates, staff adjustments, and refunded orders earning nothing.
-- Moves no money, creates no payout, changes no fee. Undo: rollback.sql.

-- 1. The share by completed deliveries is 100 for everyone.
CREATE OR REPLACE FUNCTION public.payout_tier_pct(_deliveries integer)
 RETURNS integer LANGUAGE sql IMMUTABLE
AS $function$
  SELECT 100
$function$;

-- 2. The share actually applied: the old ceiling of 95 becomes 100; a seller with no record yet gets 100 (was 10).
CREATE OR REPLACE FUNCTION public.seller_release_pct(_seller uuid)
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE WHEN t.frozen THEN 0
                ELSE LEAST(100, GREATEST(0, COALESCE(t.manual_override_pct, t.instant_release_pct))) END
    FROM public.seller_trust t WHERE t.user_id = _seller), 100)
$function$;

-- 3. A staff reset of a seller's standing returns them to the full share (was 10 / 90). Same checks as before.
CREATE OR REPLACE FUNCTION public.admin_reset_seller_trust(_user_id uuid, _reason text)
 RETURNS seller_trust LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _row public.seller_trust;
BEGIN IF auth.role() IN ('authenticated','anon') AND (NOT public.security_actor_active() OR NOT public.staff_code_unlocked()) THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE='42501'; END IF;
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.seller_trust
     SET completed_deliveries = 0,
         tier = 'new',
         instant_release_pct = 100,
         pending_release_pct = 0,
         manual_override_pct = NULL,
         frozen = false,
         updated_at = now()
   WHERE user_id = _user_id
   RETURNING * INTO _row;

  INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
  VALUES (_user_id, 'manual_trust_reset', 'medium', 'reset_progression',
          jsonb_build_object('admin_id', auth.uid(), 'reason', _reason));

  RETURN _row;
END $function$;

-- 4. Existing sellers: recompute each stored share with the unchanged standing step, so protective
--    reductions and freezes are kept exactly as that step decides them. One seller's failure skips only that seller.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT user_id FROM public.seller_trust ORDER BY user_id LOOP
    BEGIN PERFORM public.recalc_seller_trust(r.user_id);
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout share not recomputed for %: %', r.user_id, SQLERRM; END;
  END LOOP;
END $$;
