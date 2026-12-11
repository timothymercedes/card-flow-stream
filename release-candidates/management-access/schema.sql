-- Management access protection and automatic management following (WP1-11 and WP1-12).
-- REVIEW CANDIDATE: not applied to the live database. Safe to run twice. Changes no existing table column, policy or row.

-- ───────────── 1. Automatic management following ─────────────
-- A rule, not stored rows: the Owner and every active Administrator are connected to every member the moment the
-- member or the Administrator exists, and disconnected the moment the role is removed or the account is suspended.
-- Nothing is written to the follows table, so no follow notice is sent, follower counts, rewards, achievements and
-- rankings are unaffected, personal follows stay exactly as they are, and no duplicate can exist.
CREATE OR REPLACE FUNCTION public.management_follow_managers()
RETURNS TABLE(id uuid, role text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT r.user_id, CASE WHEN bool_or(r.role = 'owner') THEN 'owner' ELSE 'admin' END
  FROM public.user_roles r
  WHERE r.role IN ('owner', 'admin') AND public.has_role(r.user_id, r.role)   -- has_role is false for suspended, banned and deleted accounts
  GROUP BY r.user_id
$$;
REVOKE ALL ON FUNCTION public.management_follow_managers() FROM PUBLIC, anon, authenticated;

-- Who in management is connected to a member. A member sees their own; Owner and Administrators see anyone's.
CREATE OR REPLACE FUNCTION public.management_followers(_member uuid)
RETURNS TABLE(id uuid, username text, avatar_url text, role text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT p.id, p.username, p.avatar_url, m.role
  FROM public.management_follow_managers() m JOIN public.profiles p ON p.id = m.id
  WHERE m.id <> _member
    AND EXISTS (SELECT 1 FROM public.profiles x WHERE x.id = _member)
    AND (auth.uid() = _member OR public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'))
  ORDER BY (m.role = 'owner') DESC, p.username
$$;
REVOKE ALL ON FUNCTION public.management_followers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.management_followers(uuid) TO authenticated, service_role;

-- True when _manager is connected to _member by the management rule. It grants nothing: no policy reads it.
CREATE OR REPLACE FUNCTION public.is_management_follow(_manager uuid, _member uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT _manager <> _member AND EXISTS (SELECT 1 FROM public.management_follow_managers() m WHERE m.id = _manager)
    AND EXISTS (SELECT 1 FROM public.profiles x WHERE x.id = _member)
    AND (auth.uid() IN (_manager, _member) OR public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'))
$$;
REVOKE ALL ON FUNCTION public.is_management_follow(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_management_follow(uuid, uuid) TO authenticated, service_role;

-- ───────────── 2. Essential official notices cannot be switched off ─────────────
-- Security warnings, case communications and official management notices reach the member's notification bell even
-- when they turned notices off. Bell only: push, email and text keep following the member's own settings.
-- Only the server and active staff may send one; the existing notice rules (length, internal link, hourly cap) still apply.
CREATE OR REPLACE FUNCTION public.notify_official(_user_id uuid, _kind text, _body text, _link text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _type text; _id uuid;
BEGIN
  IF _user_id IS NULL THEN RETURN NULL; END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'moderator') OR public.has_role(auth.uid(), 'support')) THEN
    RAISE EXCEPTION 'Only platform management may send official notices';
  END IF;
  IF auth.uid() IS NULL AND current_setting('role', true) IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'Sign-in required'; END IF;
  _type := CASE _kind WHEN 'security' THEN 'warning' WHEN 'case' THEN 'support' WHEN 'official' THEN 'announcement' END;
  IF _type IS NULL THEN RAISE EXCEPTION 'Unknown official notice kind'; END IF;
  INSERT INTO public.notifications (user_id, type, body, link) VALUES (_user_id, _type, _body, _link) RETURNING id INTO _id;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.notify_official(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_official(uuid, text, text, text) TO authenticated, service_role;

-- ───────────── 3. Investigation records cannot be erased ─────────────
-- Reports, tickets, restrictions, name history and staff audit history are closed or resolved, never deleted, by any
-- signed-in account (staff included). Only the server may remove a row, for an approved retention purge.
CREATE OR REPLACE FUNCTION public.management_record_keep() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'Management records are kept: % rows are closed or resolved, not deleted', TG_TABLE_NAME;
  END IF;
  RETURN OLD;
END $$;
DO $$
DECLARE _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['moderation_reports','user_reports','support_tickets','support_ticket_messages','admin_action_log','username_history','store_name_history','user_suspensions','security_events','staff_private_access_log'] LOOP
    IF to_regclass('public.' || _t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_management_record_keep ON public.%I', _t);
      EXECUTE format('CREATE TRIGGER trg_management_record_keep BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.management_record_keep()', _t);
    END IF;
  END LOOP;
END $$;

-- ───────────── 4. Removing or suspending a staff role ends privileged sessions at once ─────────────
-- Role checks already fail the moment a role is removed or the account is suspended. This also ends every unlocked
-- staff-area session for that account, and records it in the administration history.
CREATE OR REPLACE FUNCTION public.management_end_privileged_sessions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _uid uuid; _n integer; _why text;
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    IF OLD.role::text NOT IN ('owner', 'admin', 'moderator', 'support') THEN RETURN OLD; END IF;
    _uid := OLD.user_id; _why := 'staff role removed: ' || OLD.role::text;
  ELSE
    IF NOT NEW.active OR (NEW.expires_at IS NOT NULL AND NEW.expires_at <= now()) THEN RETURN NEW; END IF;
    _uid := NEW.user_id; _why := 'account suspended';
  END IF;
  DELETE FROM public.staff_auth_unlocks WHERE user_id = _uid;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 AND auth.uid() IS NOT NULL THEN
    INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, subject_user_id, reason, after_state)
    VALUES (auth.uid(), 'privileged_sessions_ended', 'staff_auth_unlocks', _uid::text, _uid, _why, jsonb_build_object('sessions', _n));
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS trg_roles_end_privileged_sessions ON public.user_roles;
CREATE TRIGGER trg_roles_end_privileged_sessions AFTER DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.management_end_privileged_sessions();
DROP TRIGGER IF EXISTS trg_suspension_end_privileged_sessions ON public.user_suspensions;
CREATE TRIGGER trg_suspension_end_privileged_sessions AFTER INSERT OR UPDATE OF active, expires_at ON public.user_suspensions FOR EACH ROW EXECUTE FUNCTION public.management_end_privileged_sessions();

-- ───────────── 5. Only the Owner grants, changes, suspends or removes staff ─────────────
-- Approved Dec 11 2026. Before this an Administrator could appoint and remove Moderators and Support, and suspend
-- any staff member. Now every staff role change and every staff suspension needs the Owner, checked in the database.
CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF _target_user = _caller THEN RAISE EXCEPTION 'Staff cannot change their own role'; END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role::text IN ('admin','moderator','support') OR public.is_staff_member(_target_user) THEN
      RAISE EXCEPTION 'Only the Owner can change staff roles';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid, _role app_role)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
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
    IF _role::text IN ('admin','moderator','support') OR public.is_staff_member(_target_user) THEN
      RAISE EXCEPTION 'Only the Owner can change staff roles';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$function$;

-- The same rule on the table itself, so no other step run by a signed-in account can create, change or remove a
-- staff role. The server (no signed-in account) is unaffected.
CREATE OR REPLACE FUNCTION public.staff_role_owner_only() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _staff boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN _staff := NEW.role::text IN ('owner', 'admin', 'moderator', 'support'); END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN _staff := _staff OR OLD.role::text IN ('owner', 'admin', 'moderator', 'support'); END IF;
  IF _staff AND NOT public.has_role(auth.uid(), 'owner') THEN RAISE EXCEPTION 'Only the Owner can change staff roles'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS trg_staff_role_owner_only ON public.user_roles;
CREATE TRIGGER trg_staff_role_owner_only BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.staff_role_owner_only();

-- Suspending or reinstating a staff member needs the Owner. Members are suspended exactly as before.
CREATE OR REPLACE FUNCTION public.staff_suspension_owner_only() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.is_staff_member(NEW.user_id) AND NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'Only the Owner can suspend or reinstate a staff member';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_staff_suspension_owner_only ON public.user_suspensions;
CREATE TRIGGER trg_staff_suspension_owner_only BEFORE INSERT OR UPDATE ON public.user_suspensions FOR EACH ROW EXECUTE FUNCTION public.staff_suspension_owner_only();

-- A suspended, banned or deleted staff account has no staff role for the access-code step either, so it can neither
-- keep nor open a staff-area session. (has_role is already false for those accounts.)
CREATE OR REPLACE FUNCTION public.staff_auth_role(_uid uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
    AND public.has_role(user_id, role)
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $function$;
