CREATE OR REPLACE FUNCTION public.check_username_change_eligibility()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _elig jsonb;
BEGIN
  IF NEW.username IS NOT DISTINCT FROM OLD.username OR NEW.username IS NULL THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner') THEN RETURN NEW; END IF;
  _elig := public.username_change_eligibility(NEW.id);
  IF NOT (_elig->>'allowed')::boolean THEN
    RAISE EXCEPTION 'Name changes are locked for this account (%).', _elig->>'reason' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $function$;
