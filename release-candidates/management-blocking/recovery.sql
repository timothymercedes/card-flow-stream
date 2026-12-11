-- Switches the package off: the two steps go back to exactly what ran live before. Block records are never removed,
-- so a block of a staff member made meanwhile stays; only new ones are refused again.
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
CREATE OR REPLACE FUNCTION public.social_users_unblocked(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ SELECT _owner=auth.uid() OR NOT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_owner AND b.blocked_id=auth.uid()) OR (b.blocker_id=auth.uid() AND b.blocked_id=_owner)) $function$;
DROP FUNCTION IF EXISTS public.is_official_account(uuid);
