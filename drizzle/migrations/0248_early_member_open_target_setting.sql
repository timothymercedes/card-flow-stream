CREATE OR REPLACE FUNCTION public.early_member_open(_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; v_n integer := 0;
BEGIN
  IF NOT public.early_member_is_owner(_actor) THEN RETURN jsonb_build_object('ok', false, 'reason', 'owner_only'); END IF;
  PERFORM 1 FROM public.early_member_settings FOR UPDATE;
  IF (SELECT assigning FROM public.early_member_settings) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_open'); END IF;
  FOR r IN SELECT u.id FROM auth.users u ORDER BY u.created_at, u.id LOOP
    IF public.early_member_assign(r.id, 'existing_member') IS NOT NULL THEN v_n := v_n + 1; END IF;
  END LOOP;
  UPDATE public.early_member_settings SET assigning = true, opened_at = now(), opened_by = _actor WHERE id = true;
  INSERT INTO public.early_member_events (event, actor_id, details) VALUES ('opened', _actor, jsonb_build_object('existing_members', v_n));
  RETURN jsonb_build_object('ok', true, 'assigned', v_n);
END $function$;