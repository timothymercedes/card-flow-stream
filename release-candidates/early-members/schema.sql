-- PullBid Live Early Member Collection: permanent recognition badges for the first 1,000 eligible members.
-- Recognition only: nothing here touches money, fees, commissions, orders or the Founder Program.
-- Numbers are given by the database alone, in order, one per account, and are never changed, reused or removed.
-- No number is given until the Owner opens the collection (early_member_open), which numbers existing members by registration date.

CREATE TABLE public.early_member_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  assigning boolean NOT NULL DEFAULT false, opened_at timestamptz, opened_by uuid
);
INSERT INTO public.early_member_settings (id) VALUES (true);

-- Accounts that never receive a number: internal test, demonstration and official accounts, bots and confirmed fraud.
CREATE TABLE public.early_member_exclusions (
  user_id uuid PRIMARY KEY,
  reason text NOT NULL CHECK (reason IN ('internal_test','demo','official_account','bot','fraud')),
  note text, added_by uuid, added_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.early_members (
  member_no integer PRIMARY KEY CHECK (member_no BETWEEN 1 AND 1000),
  user_id uuid NOT NULL UNIQUE,
  tier text NOT NULL CHECK (tier IN ('original_50','pioneer_100','elite_200','first_500','first_1000')),
  registered_at timestamptz NOT NULL,
  basis text NOT NULL CHECK (basis IN ('existing_member','registration')),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz, revoked_reason text, revoked_by uuid
);

CREATE TABLE public.early_member_events (
  id bigserial PRIMARY KEY, event text NOT NULL CHECK (event IN ('opened','assigned','excluded','revoked')),
  member_no integer, user_id uuid, actor_id uuid, details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.early_member_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_member_exclusions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_member_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.early_member_settings, public.early_member_exclusions, public.early_members, public.early_member_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.early_member_events_id_seq FROM PUBLIC, anon, authenticated;
-- The server may read the directory and history for the Owner; it changes them only through the functions below.
GRANT SELECT ON public.early_member_settings, public.early_member_exclusions, public.early_members, public.early_member_events TO service_role;

-- ---------- permanence: a number is never deleted, moved to another account or renumbered, whoever asks ----------
CREATE FUNCTION public.early_member_keep() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Early Member records are permanent'; END IF;
  IF TG_TABLE_NAME = 'early_member_events' THEN RAISE EXCEPTION 'Early Member history cannot be changed'; END IF;
  IF NEW.member_no IS DISTINCT FROM OLD.member_no OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.tier IS DISTINCT FROM OLD.tier
     OR NEW.registered_at IS DISTINCT FROM OLD.registered_at OR NEW.basis IS DISTINCT FROM OLD.basis OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at THEN
    RAISE EXCEPTION 'An Early Member number cannot be changed or transferred';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'This Early Member record is closed'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER early_members_keep BEFORE UPDATE OR DELETE ON public.early_members FOR EACH ROW EXECUTE FUNCTION public.early_member_keep();
CREATE TRIGGER early_members_keep_all BEFORE TRUNCATE ON public.early_members FOR EACH STATEMENT EXECUTE FUNCTION public.early_member_keep();
CREATE TRIGGER early_member_events_keep BEFORE UPDATE OR DELETE ON public.early_member_events FOR EACH ROW EXECUTE FUNCTION public.early_member_keep();
CREATE TRIGGER early_member_events_keep_all BEFORE TRUNCATE ON public.early_member_events FOR EACH STATEMENT EXECUTE FUNCTION public.early_member_keep();

-- ---------- the five classifications ----------
CREATE FUNCTION public.early_member_tier(_no integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _no BETWEEN 1 AND 50 THEN 'original_50' WHEN _no BETWEEN 51 AND 100 THEN 'pioneer_100' WHEN _no BETWEEN 101 AND 200 THEN 'elite_200'
              WHEN _no BETWEEN 201 AND 500 THEN 'first_500' WHEN _no BETWEEN 501 AND 1000 THEN 'first_1000' END $$;
CREATE FUNCTION public.early_member_tier_name(_tier text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _tier WHEN 'original_50' THEN 'Original 50' WHEN 'pioneer_100' THEN 'Pioneer 100' WHEN 'elite_200' THEN 'Elite 200' WHEN 'first_500' THEN 'First 500' WHEN 'first_1000' THEN 'First 1,000' END $$;

CREATE FUNCTION public.early_member_is_owner(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user AND r.role = 'owner') $$;

-- A real, confirmed, current account that is not on the exclusion list.
CREATE FUNCTION public.early_member_eligible(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id
                 WHERE u.id = _user AND u.deleted_at IS NULL AND u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until <= now()))
     AND NOT EXISTS (SELECT 1 FROM public.early_member_exclusions x WHERE x.user_id = _user) $$;

-- The only place a number is given. One at a time (a lock), the next number after the highest ever used, so a number is never reused.
CREATE FUNCTION public.early_member_assign(_user uuid, _basis text DEFAULT 'registration') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_no integer; v_reg timestamptz;
BEGIN
  IF _user IS NULL THEN RETURN NULL; END IF;
  SELECT member_no INTO v_no FROM public.early_members WHERE user_id = _user;
  IF v_no IS NOT NULL THEN RETURN v_no; END IF;
  IF _basis <> 'existing_member' AND NOT (SELECT assigning FROM public.early_member_settings) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('early_members'));
  SELECT member_no INTO v_no FROM public.early_members WHERE user_id = _user;
  IF v_no IS NOT NULL THEN RETURN v_no; END IF;
  IF NOT public.early_member_eligible(_user) THEN RETURN NULL; END IF;
  SELECT coalesce(max(member_no), 0) + 1 INTO v_no FROM public.early_members;
  IF v_no > 1000 THEN RETURN NULL; END IF;
  SELECT created_at INTO v_reg FROM auth.users WHERE id = _user;
  INSERT INTO public.early_members (member_no, user_id, tier, registered_at, basis) VALUES (v_no, _user, public.early_member_tier(v_no), coalesce(v_reg, now()), _basis);
  INSERT INTO public.early_member_events (event, member_no, user_id, details) VALUES ('assigned', v_no, _user, jsonb_build_object('basis', _basis, 'tier', public.early_member_tier(v_no)));
  RETURN v_no;
END $$;

-- Owner, once: numbers every eligible existing member by original registration date, then lets new registrations continue the count.
CREATE FUNCTION public.early_member_open(_actor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

-- Owner: keeps an internal, demonstration, official, automated or fraudulent account out before it has a number.
CREATE FUNCTION public.early_member_exclude(_actor uuid, _user uuid, _reason text, _note text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.early_member_is_owner(_actor) THEN RETURN jsonb_build_object('ok', false, 'reason', 'owner_only'); END IF;
  IF _reason NOT IN ('internal_test','demo','official_account','bot','fraud') THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_reason'); END IF;
  IF EXISTS (SELECT 1 FROM public.early_members WHERE user_id = _user) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_numbered'); END IF;
  INSERT INTO public.early_member_exclusions (user_id, reason, note, added_by) VALUES (_user, _reason, _note, _actor) ON CONFLICT (user_id) DO NOTHING;
  IF FOUND THEN INSERT INTO public.early_member_events (event, user_id, actor_id, details) VALUES ('excluded', _user, _actor, jsonb_build_object('reason', _reason, 'note', _note)); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- Owner: closes a badge given to an account later confirmed as a test, a bot or fraud. The number stays used and is never given again.
CREATE FUNCTION public.early_member_revoke(_actor uuid, _member_no integer, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid;
BEGIN
  IF NOT public.early_member_is_owner(_actor) THEN RETURN jsonb_build_object('ok', false, 'reason', 'owner_only'); END IF;
  IF _reason NOT IN ('internal_test','bot','fraud') THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_reason'); END IF;
  UPDATE public.early_members SET revoked_at = now(), revoked_reason = _reason, revoked_by = _actor WHERE member_no = _member_no AND revoked_at IS NULL RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  INSERT INTO public.early_member_exclusions (user_id, reason, added_by) VALUES (v_user, _reason, _actor) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.early_member_events (event, member_no, user_id, actor_id, details) VALUES ('revoked', _member_no, v_user, _actor, jsonb_build_object('reason', _reason));
  RETURN jsonb_build_object('ok', true);
END $$;

-- A signed-in member asks for their own place. The account is taken from the session, never from what the browser sends.
CREATE FUNCTION public.early_member_check() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_no integer;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  v_no := public.early_member_assign(auth.uid(), 'registration');
  RETURN (SELECT member_no FROM public.early_members WHERE member_no = v_no AND revoked_at IS NULL);
END $$;

-- A new account that is already confirmed (Google, Apple) takes the next number as it registers. It can never block a registration.
CREATE FUNCTION public.early_member_on_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN PERFORM public.early_member_assign(NEW.id, 'registration'); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NEW;
END $$;
CREATE TRIGGER early_member_on_profile AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.early_member_on_profile();

-- What anyone may see: which of these accounts hold a badge, the number and the classification. Nothing else about the account.
CREATE FUNCTION public.early_member_badges(_ids uuid[]) RETURNS TABLE (user_id uuid, member_no integer, tier text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.user_id, m.member_no, m.tier FROM public.early_members m
  WHERE m.revoked_at IS NULL AND m.user_id = ANY ((_ids)[1:200]) $$;

REVOKE ALL ON FUNCTION public.early_member_keep(), public.early_member_is_owner(uuid), public.early_member_eligible(uuid), public.early_member_assign(uuid, text), public.early_member_open(uuid),
  public.early_member_exclude(uuid, uuid, text, text), public.early_member_revoke(uuid, integer, text), public.early_member_check(), public.early_member_on_profile(), public.early_member_badges(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.early_member_open(uuid), public.early_member_exclude(uuid, uuid, text, text), public.early_member_revoke(uuid, integer, text), public.early_member_assign(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.early_member_check() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.early_member_badges(uuid[]) TO anon, authenticated, service_role;

-- ---------- the profile badge list gains the Early Member badge, beside staff, seller and Founder badges ----------
CREATE OR REPLACE FUNCTION public.get_profile_badges(_user_id uuid)
 RETURNS TABLE(badge text, label text, tier text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _p record; _role text; _f record; _e record;
BEGIN
  SELECT r.role::text INTO _role FROM public.user_roles r WHERE r.user_id = _user_id
    AND r.role IN ('owner','admin','moderator','support')
    ORDER BY array_position(ARRAY['owner','admin','moderator','support'], r.role::text) LIMIT 1;
  IF _role IS NOT NULL THEN
    badge := _role; label := initcap(_role); tier := 'staff'; RETURN NEXT;
  END IF;
  SELECT verification_status, live_verified, seller_status INTO _p FROM public.profiles WHERE id = _user_id;
  IF _p.verification_status IN ('approved','verified') OR coalesce(_p.live_verified,false) THEN
    badge := 'verified'; label := 'Verified'; tier := 'identity'; RETURN NEXT;
  END IF;
  IF _p.seller_status = 'approved' THEN
    badge := 'approved_seller'; label := 'Approved Seller'; tier := 'seller'; RETURN NEXT;
  END IF;
  IF EXISTS (SELECT 1 FROM public.seller_badge_status s WHERE s.seller_id = _user_id AND s.trusted_active) THEN
    badge := 'trusted_seller'; label := 'Trusted Seller'; tier := 'trusted'; RETURN NEXT;
  END IF;
  SELECT fo.founder_no, fo.tier AS founder_tier, fo.classification INTO _f FROM public.founders fo WHERE fo.user_id = _user_id AND fo.recognition_revoked_at IS NULL AND fo.removed_at IS NULL;
  IF _f.founder_no IS NOT NULL THEN
    IF _f.classification = 'legendary' THEN
      badge := 'founder_legendary'; label := 'Legendary Founder'; tier := 'founder'; RETURN NEXT;
    ELSE
      badge := 'founder_' || _f.founder_tier; label := initcap(_f.founder_tier) || ' Founder #' || _f.founder_no; tier := 'founder'; RETURN NEXT;
    END IF;
  END IF;
  SELECT m.member_no, m.tier AS early_tier INTO _e FROM public.early_members m WHERE m.user_id = _user_id AND m.revoked_at IS NULL;
  IF _e.member_no IS NOT NULL THEN
    badge := 'early_' || _e.early_tier; label := public.early_member_tier_name(_e.early_tier) || ' · #' || _e.member_no; tier := 'early_member'; RETURN NEXT;
  END IF;
  RETURN;
END $function$;
