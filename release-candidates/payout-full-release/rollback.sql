-- Restores the earlier payout steps exactly (10/30/70/95% by deliveries, ceiling 95) and recomputes stored shares.
-- Keeps every record. Money already withdrawn stays withdrawn; nothing is taken back.
CREATE OR REPLACE FUNCTION public.payout_tier_pct(_deliveries integer)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE WHEN _deliveries >= 100 THEN 95 WHEN _deliveries >= 75 THEN 70
              WHEN _deliveries >= 50 THEN 30 ELSE 10 END
$function$
;
CREATE OR REPLACE FUNCTION public.seller_release_pct(_seller uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE WHEN t.frozen THEN 0
                ELSE LEAST(95, GREATEST(0, COALESCE(t.manual_override_pct, t.instant_release_pct))) END
    FROM public.seller_trust t WHERE t.user_id = _seller), 10)
$function$
;
CREATE OR REPLACE FUNCTION public.admin_reset_seller_trust(_user_id uuid, _reason text)
 RETURNS seller_trust
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.seller_trust;
BEGIN IF auth.role() IN ('authenticated','anon') AND (NOT public.security_actor_active() OR NOT public.staff_code_unlocked()) THEN RAISE EXCEPTION 'Personal staff authorization required' USING ERRCODE='42501'; END IF;
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.seller_trust
     SET completed_deliveries = 0,
         tier = 'new',
         instant_release_pct = 10,
         pending_release_pct = 90,
         manual_override_pct = NULL,
         frozen = false,
         updated_at = now()
   WHERE user_id = _user_id
   RETURNING * INTO _row;

  INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
  VALUES (_user_id, 'manual_trust_reset', 'medium', 'reset_progression',
          jsonb_build_object('admin_id', auth.uid(), 'reason', _reason));

  RETURN _row;
END $function$
;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT user_id FROM public.seller_trust ORDER BY user_id LOOP
    BEGIN PERFORM public.recalc_seller_trust(r.user_id);
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'payout share not recomputed for %: %', r.user_id, SQLERRM; END;
  END LOOP;
END $$;
