-- Exact copies of the steps this package reads or replaces, read from the live database Dec 11 2026.
CREATE OR REPLACE FUNCTION public.comm_users_blocked(_a uuid, _b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = _a AND b.blocked_id = _b) OR (b.blocker_id = _b AND b.blocked_id = _a));
$function$;
CREATE OR REPLACE FUNCTION public.social_users_unblocked(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ SELECT _owner=auth.uid() OR NOT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_owner AND b.blocked_id=auth.uid()) OR (b.blocker_id=auth.uid() AND b.blocked_id=_owner)) $function$;
CREATE OR REPLACE FUNCTION public.staff_auth_code_valid(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.staff_auth_codes c WHERE c.user_id = _uid AND c.code_hash IS NOT NULL
    AND c.set_at >= (SELECT min(r.created_at) FROM public.user_roles r WHERE r.user_id = _uid AND r.role::text IN ('owner','admin','moderator','support'))) $function$;
CREATE OR REPLACE FUNCTION public.staff_code_unlocked() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT auth.uid() IS NOT NULL AND public.staff_auth_role(auth.uid()) IS NOT NULL AND public.staff_auth_code_valid(auth.uid())
    AND EXISTS (SELECT 1 FROM public.staff_auth_unlocks u WHERE u.user_id = auth.uid() AND u.session_id = auth.jwt()->>'session_id' AND u.expires_at > now()) $function$;
CREATE OR REPLACE FUNCTION public.user_blocks_protect_admins() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.blocker_id = NEW.blocked_id THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;
  IF public.is_staff_member(NEW.blocked_id) THEN
    RAISE EXCEPTION 'Staff members cannot be blocked';
  END IF;
  RETURN NEW;
END;
$function$;
