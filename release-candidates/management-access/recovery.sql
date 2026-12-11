-- Switches the package off. No record is removed: nothing here ever stored rows of its own.
DROP TRIGGER IF EXISTS trg_roles_end_privileged_sessions ON public.user_roles;
DROP TRIGGER IF EXISTS trg_suspension_end_privileged_sessions ON public.user_suspensions;
DO $$ DECLARE _t text; BEGIN
  FOREACH _t IN ARRAY ARRAY['moderation_reports','user_reports','support_tickets','support_ticket_messages','admin_action_log','username_history','store_name_history','user_suspensions','security_events','staff_private_access_log'] LOOP
    IF to_regclass('public.' || _t) IS NOT NULL THEN EXECUTE format('DROP TRIGGER IF EXISTS trg_management_record_keep ON public.%I', _t); END IF;
  END LOOP; END $$;
DROP FUNCTION IF EXISTS public.management_end_privileged_sessions();
DROP FUNCTION IF EXISTS public.management_record_keep();
DROP FUNCTION IF EXISTS public.notify_official(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.is_management_follow(uuid, uuid);
DROP FUNCTION IF EXISTS public.management_followers(uuid);
DROP FUNCTION IF EXISTS public.management_follow_managers();
-- Section 5: the staff-authority steps go back to exactly what ran live before (Dec 11 2026).
DROP TRIGGER IF EXISTS trg_staff_role_owner_only ON public.user_roles;
DROP TRIGGER IF EXISTS trg_staff_suspension_owner_only ON public.user_suspensions;
DROP FUNCTION IF EXISTS public.staff_role_owner_only();
DROP FUNCTION IF EXISTS public.staff_suspension_owner_only();

CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='admin') THEN
      RAISE EXCEPTION 'Only the owner can modify administrators';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$function$;

CREATE OR REPLACE FUNCTION public.staff_auth_role(_uid uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $function$;
