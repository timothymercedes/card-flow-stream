CREATE OR REPLACE FUNCTION public.admin_clear_buyer_restriction(_restriction_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _target uuid;
BEGIN
  IF NOT (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  SELECT user_id INTO _target FROM public.buyer_restrictions WHERE id = _restriction_id;
  IF _target IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _target = auth.uid() THEN
    RAISE EXCEPTION 'cannot_clear_own_restriction';
  END IF;
  UPDATE public.buyer_restrictions
     SET active = false, cleared_at = now(), cleared_by = auth.uid()
   WHERE id = _restriction_id;
END;
$function$;

GRANT SELECT ON public.communities TO anon, authenticated;
DROP POLICY IF EXISTS "Official communities are public" ON public.communities;
CREATE POLICY "Official communities are public" ON public.communities
  FOR SELECT TO anon, authenticated USING (is_official = true);