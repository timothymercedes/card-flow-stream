-- Founder enrollment by application and Owner approval; Founder / Legendary Founder classification; individual monthly limits;
-- Owner-only management guarded inside the database. Adds to the Founder Program (0239/0240); no money rule changes except that a
-- founder's own monthly limit, when the Owner sets one, replaces the program-wide limit for that founder.
-- Every program switch keeps its current value. Nothing is deleted.

-- ---------- settings ----------
ALTER TABLE public.founder_program_settings
  ADD COLUMN enrollment_limit integer DEFAULT 1000 CHECK (enrollment_limit IS NULL OR enrollment_limit >= 0),   -- NULL = unlimited
  ADD COLUMN monthly_budget_cents bigint CHECK (monthly_budget_cents IS NULL OR monthly_budget_cents >= 0);      -- planning figure only

-- ---------- founders ----------
ALTER TABLE public.founders DROP CONSTRAINT founders_founder_no_check;
ALTER TABLE public.founders ADD CONSTRAINT founders_founder_no_check CHECK (founder_no >= 1);
ALTER TABLE public.founders
  ADD COLUMN classification text NOT NULL DEFAULT 'founder' CHECK (classification IN ('founder','legendary')),
  ADD COLUMN monthly_cap_cents bigint CHECK (monthly_cap_cents IS NULL OR monthly_cap_cents >= 0),
  ADD COLUMN agreement_note text CHECK (agreement_note IS NULL OR length(agreement_note) <= 4000),
  ADD COLUMN owner_suspended_at timestamptz,
  ADD COLUMN owner_suspended_reason text,
  ADD COLUMN removed_at timestamptz,
  ADD COLUMN removed_reason text,
  ADD COLUMN approved_by uuid,
  ADD COLUMN application_id uuid;

CREATE OR REPLACE FUNCTION public.founder_tier(_no integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _no BETWEEN 1 AND 100 THEN 'diamond' WHEN _no BETWEEN 101 AND 500 THEN 'gold' WHEN _no > 500 THEN 'silver' END $$;

-- A founder's own monthly limit when the Owner set one, otherwise the program-wide limit.
CREATE FUNCTION public.founder_cap_cents(_founder uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT f.monthly_cap_cents FROM public.founders f WHERE f.user_id = _founder), (SELECT s.monthly_cap_cents FROM public.founder_program_settings s)) $$;

-- Owner suspension and removal stop new earnings from that moment; nothing already earned changes.
CREATE OR REPLACE FUNCTION public.founder_can_earn(_founder uuid, _at timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.founder_status_at(_founder, _at) IN ('active','grace','fraud_hold') AND public.founder_agreement_ok(_founder, _at)
     AND NOT EXISTS (SELECT 1 FROM public.founders f WHERE f.user_id = _founder
                      AND ((f.owner_suspended_at IS NOT NULL AND f.owner_suspended_at <= _at) OR (f.removed_at IS NOT NULL AND f.removed_at <= _at))) $$;

-- The fields only the Owner decides can change only inside an Owner step of this package. A founder row can be created only with an Owner's approval.
CREATE FUNCTION public.founder_owner_fields_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_actor uuid := nullif(current_setting('founder.owner_actor', true), '')::uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.approved_by IS NULL OR NOT public.has_role(NEW.approved_by, 'owner'::app_role) OR v_actor IS DISTINCT FROM NEW.approved_by THEN
      RAISE EXCEPTION 'a Founder is enrolled only with the Owner''s approval' USING ERRCODE = '42501';
    END IF;
    IF NEW.approved_by = NEW.user_id THEN RAISE EXCEPTION 'nobody approves their own Founder enrollment' USING ERRCODE = '42501'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.classification IS DISTINCT FROM OLD.classification OR NEW.monthly_cap_cents IS DISTINCT FROM OLD.monthly_cap_cents OR NEW.agreement_note IS DISTINCT FROM OLD.agreement_note
     OR NEW.owner_suspended_at IS DISTINCT FROM OLD.owner_suspended_at OR NEW.owner_suspended_reason IS DISTINCT FROM OLD.owner_suspended_reason
     OR NEW.removed_at IS DISTINCT FROM OLD.removed_at OR NEW.removed_reason IS DISTINCT FROM OLD.removed_reason
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.application_id IS DISTINCT FROM OLD.application_id THEN
    IF v_actor IS NULL OR NOT public.has_role(v_actor, 'owner'::app_role) OR v_actor = NEW.user_id THEN
      RAISE EXCEPTION 'only the Owner changes a Founder''s classification, limit, agreement or standing' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER founders_owner_fields BEFORE INSERT OR UPDATE ON public.founders FOR EACH ROW EXECUTE FUNCTION public.founder_owner_fields_guard();

-- ---------- applications ----------
CREATE TABLE public.founder_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,                              -- no cascade: the record outlives the account
  kind text NOT NULL DEFAULT 'application' CHECK (kind IN ('application','invitation')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','waitlisted','invited','approved','rejected','withdrawn','declined')),
  classification text NOT NULL DEFAULT 'founder' CHECK (classification IN ('founder','legendary')),
  monthly_cap_cents bigint CHECK (monthly_cap_cents IS NULL OR monthly_cap_cents >= 0),
  message text CHECK (message IS NULL OR length(message) <= 2000),
  username_at_apply text,
  identity_keys text[] NOT NULL DEFAULT '{}',
  linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  agreement_version integer,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  decision_reason text
);
CREATE UNIQUE INDEX founder_applications_one_open ON public.founder_applications (user_id) WHERE status IN ('pending','waitlisted','invited');
CREATE INDEX founder_applications_status_idx ON public.founder_applications (status, submitted_at DESC);
CREATE INDEX founder_applications_user_idx ON public.founder_applications (user_id, submitted_at DESC);
ALTER TABLE public.founder_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_applications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_applications TO service_role;
CREATE FUNCTION public.founder_keep_application() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'a Founder application is never deleted' USING ERRCODE = '23514'; END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at OR NEW.kind IS DISTINCT FROM OLD.kind
     OR OLD.status IN ('approved','rejected','withdrawn','declined') THEN
    RAISE EXCEPTION 'a decided Founder application never changes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER founder_applications_keep BEFORE UPDATE OR DELETE ON public.founder_applications FOR EACH ROW EXECUTE FUNCTION public.founder_keep_application();

-- Tells every Owner account; a failed notice never blocks the step.
CREATE FUNCTION public.founder_tell_owners(_body text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o record;
BEGIN
  FOR o IN SELECT user_id FROM public.user_roles WHERE role = 'owner'::app_role LOOP
    BEGIN PERFORM public.notify_user(_user_id => o.user_id, _type => 'system', _category => 'account', _body => left(_body, 480), _link => '/admin/owner/founders');
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
END $$;
CREATE FUNCTION public.founder_tell_member(_user uuid, _body text, _link text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN PERFORM public.notify_user(_user_id => _user, _type => 'system', _category => 'account', _body => left(_body, 480), _link => _link);
  EXCEPTION WHEN OTHERS THEN NULL; END;
END $$;

-- Claiming a number without approval no longer exists.
CREATE OR REPLACE FUNCTION public.founder_join(_user_id uuid, _identity_keys text[], _linked uuid[], _agreement_version integer, _evidence jsonb DEFAULT '{}'::jsonb, _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT jsonb_build_object('ok', false, 'reason', 'approval_required') $$;

-- The one place a Founder row is created. Called only by the Owner steps below.
CREATE FUNCTION public.founder_enroll(_user uuid, _keys text[], _linked uuid[], _classification text, _cap bigint, _agreement_version integer, _evidence jsonb, _approved_by uuid, _application uuid, _at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; p record; u record; v_no integer; v_code text; v_ver integer; v_sha text;
  v_keys text[] := coalesce(_keys, '{}'); v_linked uuid[] := coalesce(_linked, '{}');
BEGIN
  IF NOT public.has_role(_approved_by, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF _approved_by = _user THEN RAISE EXCEPTION 'forbidden: nobody approves their own Founder enrollment'; END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_join', 0));
  IF EXISTS (SELECT 1 FROM public.founders WHERE user_id = _user) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_founder'); END IF;
  SELECT username INTO p FROM public.profiles WHERE id = _user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  SELECT banned_until, deleted_at INTO u FROM auth.users WHERE id = _user;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  IF (u.banned_until IS NOT NULL AND u.banned_until > _at)
     OR EXISTS (SELECT 1 FROM public.user_suspensions x WHERE x.user_id = _user AND x.active AND (x.expires_at IS NULL OR x.expires_at > _at)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_in_good_standing');
  END IF;
  IF EXISTS (SELECT 1 FROM public.founders f WHERE f.identity_keys && v_keys OR _user = ANY(f.linked_user_ids) OR f.user_id = ANY(v_linked) OR f.linked_user_ids && v_linked
               OR public.founder_related(f.user_id, _user)) THEN
    PERFORM public.founder_log(_approved_by, 'enroll_refused_duplicate_person', _user::text, '{}'::jsonb);
    RETURN jsonb_build_object('ok', false, 'reason', 'duplicate_person');
  END IF;
  IF s.enrollment_limit IS NOT NULL AND (SELECT count(*) FROM public.founders WHERE removed_at IS NULL) >= s.enrollment_limit THEN RETURN jsonb_build_object('ok', false, 'reason', 'full'); END IF;
  SELECT coalesce(max(founder_no), 0) + 1 INTO v_no FROM public.founders;
  LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.founders WHERE referral_code = v_code);
  END LOOP;
  PERFORM set_config('founder.owner_actor', _approved_by::text, true);
  INSERT INTO public.founders (user_id, founder_no, tier, joined_at, referral_code, identity_keys, linked_user_ids, username_at_join, status_since, spins_granted, classification, monthly_cap_cents, approved_by, application_id)
  VALUES (_user, v_no, public.founder_tier(v_no), _at, v_code, v_keys, v_linked, p.username, _at, public.founder_tier_spins(public.founder_tier(v_no)), coalesce(_classification, 'founder'), _cap, _approved_by, _application);
  INSERT INTO public.founder_status_events (founder_id, from_status, to_status, effective_at, reason, actor_id) VALUES (_user, NULL, 'active', _at, 'enrolled with the Owner''s approval', _approved_by);
  v_ver := public.founder_agreement_in_force(_at);
  IF v_ver IS NOT NULL AND _agreement_version = v_ver THEN
    SELECT body_sha256 INTO v_sha FROM public.founder_agreement_versions WHERE version = v_ver;
    INSERT INTO public.founder_agreement_decisions (founder_id, version, decision, decided_at, body_sha256, evidence) VALUES (_user, v_ver, 'accepted', _at, v_sha, coalesce(_evidence, '{}'::jsonb));
  END IF;
  PERFORM public.founder_log(_approved_by, 'enrolled', _user::text, jsonb_build_object('founder_no', v_no, 'tier', public.founder_tier(v_no), 'classification', coalesce(_classification, 'founder'), 'monthly_cap_cents', _cap, 'application', _application));
  RETURN jsonb_build_object('ok', true, 'founder_no', v_no, 'tier', public.founder_tier(v_no), 'referral_code', v_code);
END $$;

-- A member applies. Nothing is granted here.
CREATE FUNCTION public.founder_apply(_user uuid, _keys text[], _linked uuid[], _message text, _agreement_version integer, _evidence jsonb DEFAULT '{}'::jsonb, _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; p record; u record; a public.founder_applications%ROWTYPE; v_ver integer; v_status text := 'pending'; v_id uuid;
  v_keys text[] := coalesce(_keys, '{}'); v_linked uuid[] := coalesce(_linked, '{}');
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_apply:' || _user::text, 0));
  IF EXISTS (SELECT 1 FROM public.founders WHERE user_id = _user) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_founder'); END IF;
  SELECT * INTO a FROM public.founder_applications WHERE user_id = _user AND status IN ('pending','waitlisted','invited');
  IF FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', CASE WHEN a.status = 'invited' THEN 'invited' ELSE 'already_applied' END); END IF;
  IF NOT s.enrollment_open THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF public.has_role(_user, 'owner'::app_role) THEN RETURN jsonb_build_object('ok', false, 'reason', 'owner'); END IF;
  SELECT username, phone_verified INTO p FROM public.profiles WHERE id = _user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  SELECT email_confirmed_at, banned_until, deleted_at INTO u FROM auth.users WHERE id = _user;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  IF u.email_confirmed_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_verified'); END IF;
  IF (u.banned_until IS NOT NULL AND u.banned_until > _at)
     OR EXISTS (SELECT 1 FROM public.user_suspensions x WHERE x.user_id = _user AND x.active AND (x.expires_at IS NULL OR x.expires_at > _at)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_in_good_standing');
  END IF;
  IF EXISTS (SELECT 1 FROM public.founder_applications x WHERE x.user_id = _user AND x.status = 'rejected' AND x.decided_at > _at - interval '30 days') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'recently_rejected');
  END IF;
  IF EXISTS (SELECT 1 FROM public.founders f WHERE f.identity_keys && v_keys OR _user = ANY(f.linked_user_ids) OR f.user_id = ANY(v_linked) OR f.linked_user_ids && v_linked
               OR public.founder_related(f.user_id, _user)) THEN
    PERFORM public.founder_log(_user, 'application_refused_duplicate_person', _user::text, '{}'::jsonb);
    RETURN jsonb_build_object('ok', false, 'reason', 'duplicate_person');
  END IF;
  v_ver := public.founder_agreement_in_force(_at);
  IF v_ver IS NOT NULL AND _agreement_version IS DISTINCT FROM v_ver THEN RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required', 'version', v_ver); END IF;
  IF s.enrollment_limit IS NOT NULL AND (SELECT count(*) FROM public.founders WHERE removed_at IS NULL) >= s.enrollment_limit THEN v_status := 'waitlisted'; END IF;
  INSERT INTO public.founder_applications (user_id, status, message, username_at_apply, identity_keys, linked_user_ids, agreement_version, evidence, flags, submitted_at)
  VALUES (_user, v_status, nullif(btrim(coalesce(_message, '')), ''), p.username, v_keys, v_linked, v_ver, coalesce(_evidence, '{}'::jsonb),
          jsonb_build_object('phone_verified', coalesce(p.phone_verified, false), 'staff', EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user AND r.role IN ('admin','moderator','support'))), _at)
  RETURNING id INTO v_id;
  PERFORM public.founder_log(_user, 'applied', _user::text, jsonb_build_object('application', v_id, 'status', v_status));
  PERFORM public.founder_tell_owners('New Founder application from @' || coalesce(p.username, 'a member') || CASE WHEN v_status = 'waitlisted' THEN ' (waitlisted: the enrollment limit is reached).' ELSE '.' END);
  RETURN jsonb_build_object('ok', true, 'status', v_status, 'id', v_id);
END $$;

CREATE FUNCTION public.founder_withdraw_application(_user uuid, _at timestamptz DEFAULT now()) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  UPDATE public.founder_applications SET status = 'withdrawn', decided_at = _at WHERE user_id = _user AND status IN ('pending','waitlisted') RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'none'); END IF;
  PERFORM public.founder_log(_user, 'application_withdrawn', _user::text, jsonb_build_object('application', v_id));
  RETURN jsonb_build_object('ok', true);
END $$;

-- The Owner decides an application: approve, reject or waitlist.
CREATE FUNCTION public.founder_decide_application(_actor uuid, _application uuid, _decision text, _reason text, _classification text DEFAULT 'founder', _cap bigint DEFAULT NULL, _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.founder_applications%ROWTYPE; r jsonb;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reason_required'); END IF;
  IF _decision NOT IN ('approve','reject','waitlist') THEN RAISE EXCEPTION 'unknown decision %', _decision; END IF;
  IF coalesce(_classification, 'founder') NOT IN ('founder','legendary') THEN RAISE EXCEPTION 'unknown classification %', _classification; END IF;
  SELECT * INTO a FROM public.founder_applications WHERE id = _application FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF a.user_id = _actor THEN RAISE EXCEPTION 'forbidden: nobody decides their own Founder application'; END IF;
  IF a.status NOT IN ('pending','waitlisted') THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_decided'); END IF;
  IF _decision = 'approve' THEN
    r := public.founder_enroll(a.user_id, a.identity_keys, a.linked_user_ids, coalesce(_classification, 'founder'), _cap, a.agreement_version, a.evidence, _actor, a.id, _at);
    IF NOT (r->>'ok')::boolean THEN RETURN r; END IF;
    UPDATE public.founder_applications SET status = 'approved', classification = coalesce(_classification, 'founder'), monthly_cap_cents = _cap, decided_at = _at, decided_by = _actor, decision_reason = _reason WHERE id = a.id;
    PERFORM public.founder_tell_member(a.user_id, 'Your Founder application was approved. Welcome, Founder #' || (r->>'founder_no') || '. Your dashboard and referral link are ready.', '/founders');
  ELSIF _decision = 'reject' THEN
    UPDATE public.founder_applications SET status = 'rejected', decided_at = _at, decided_by = _actor, decision_reason = _reason WHERE id = a.id;
    PERFORM public.founder_tell_member(a.user_id, 'Your Founder application was not approved this time.', '/founders/join');
    r := jsonb_build_object('ok', true);
  ELSE
    IF a.status = 'waitlisted' THEN RETURN jsonb_build_object('ok', true, 'repeat', true); END IF;
    UPDATE public.founder_applications SET status = 'waitlisted', decided_by = _actor, decision_reason = _reason WHERE id = a.id;
    PERFORM public.founder_tell_member(a.user_id, 'Your Founder application is on the waitlist. We will tell you when a decision is made.', '/founders/join');
    r := jsonb_build_object('ok', true);
  END IF;
  PERFORM public.founder_log(_actor, 'application_' || _decision, a.user_id::text, jsonb_build_object('application', a.id, 'reason', _reason, 'classification', _classification, 'monthly_cap_cents', _cap));
  RETURN r;
END $$;

-- The Owner invites a member; the member becomes a Founder when they accept.
CREATE FUNCTION public.founder_invite(_actor uuid, _user uuid, _classification text, _cap bigint, _reason text, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; v_id uuid;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF _actor = _user THEN RAISE EXCEPTION 'forbidden: nobody invites themselves'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reason_required'); END IF;
  IF coalesce(_classification, 'founder') NOT IN ('founder','legendary') THEN RAISE EXCEPTION 'unknown classification %', _classification; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_apply:' || _user::text, 0));
  SELECT username INTO p FROM public.profiles WHERE id = _user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  IF EXISTS (SELECT 1 FROM public.founders WHERE user_id = _user) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_founder'); END IF;
  IF EXISTS (SELECT 1 FROM public.founder_applications WHERE user_id = _user AND status IN ('pending','waitlisted','invited')) THEN RETURN jsonb_build_object('ok', false, 'reason', 'has_application'); END IF;
  INSERT INTO public.founder_applications (user_id, kind, status, classification, monthly_cap_cents, username_at_apply, submitted_at, decided_by, decision_reason)
  VALUES (_user, 'invitation', 'invited', coalesce(_classification, 'founder'), _cap, p.username, _at, _actor, _reason) RETURNING id INTO v_id;
  PERFORM public.founder_log(_actor, 'invited', _user::text, jsonb_build_object('application', v_id, 'classification', _classification, 'monthly_cap_cents', _cap, 'reason', _reason));
  PERFORM public.founder_tell_member(_user, 'You are invited to the PullBid Live Founder Program' || CASE WHEN _classification = 'legendary' THEN ' as a Legendary Founder' ELSE '' END || '. Open the invitation to accept.', '/founders/join');
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

CREATE FUNCTION public.founder_answer_invite(_user uuid, _keys text[], _linked uuid[], _accept boolean, _agreement_version integer, _evidence jsonb DEFAULT '{}'::jsonb, _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.founder_applications%ROWTYPE; r jsonb; v_ver integer;
BEGIN
  SELECT * INTO a FROM public.founder_applications WHERE user_id = _user AND status = 'invited' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_invitation'); END IF;
  IF NOT _accept THEN
    UPDATE public.founder_applications SET status = 'declined', decided_at = _at WHERE id = a.id;
    PERFORM public.founder_log(_user, 'invitation_declined', _user::text, jsonb_build_object('application', a.id));
    RETURN jsonb_build_object('ok', true, 'declined', true);
  END IF;
  -- the invitation stands only while the person who sent it is still the Owner
  IF NOT public.has_role(a.decided_by, 'owner'::app_role) THEN RETURN jsonb_build_object('ok', false, 'reason', 'invitation_expired'); END IF;
  v_ver := public.founder_agreement_in_force(_at);
  IF v_ver IS NOT NULL AND _agreement_version IS DISTINCT FROM v_ver THEN RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required', 'version', v_ver); END IF;
  r := public.founder_enroll(_user, _keys, _linked, a.classification, a.monthly_cap_cents, _agreement_version, _evidence, a.decided_by, a.id, _at);
  IF NOT (r->>'ok')::boolean THEN RETURN r; END IF;
  UPDATE public.founder_applications SET status = 'approved', identity_keys = coalesce(_keys, '{}'), linked_user_ids = coalesce(_linked, '{}'), agreement_version = v_ver, evidence = coalesce(_evidence, '{}'::jsonb), decided_at = _at WHERE id = a.id;
  PERFORM public.founder_tell_owners('@' || coalesce(a.username_at_apply, 'A member') || ' accepted the Founder invitation and is now Founder #' || (r->>'founder_no') || '.');
  RETURN r;
END $$;

-- Owner management of one founder. Never touches the ledger.
CREATE FUNCTION public.founder_owner_manage(_actor uuid, _founder uuid, _action text, _reason text, _value jsonb DEFAULT '{}'::jsonb, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.founders%ROWTYPE; v_cap bigint;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF _actor = _founder THEN RAISE EXCEPTION 'forbidden: nobody manages their own Founder record'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reason_required'); END IF;
  SELECT * INTO f FROM public.founders WHERE user_id = _founder FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_founder'); END IF;
  PERFORM set_config('founder.owner_actor', _actor::text, true);
  IF _action = 'set_classification' THEN
    IF coalesce(_value->>'classification', '') NOT IN ('founder','legendary') THEN RAISE EXCEPTION 'unknown classification'; END IF;
    UPDATE public.founders SET classification = _value->>'classification' WHERE user_id = _founder;
  ELSIF _action = 'set_monthly_cap' THEN
    v_cap := CASE WHEN _value ? 'cents' AND jsonb_typeof(_value->'cents') = 'number' THEN (_value->>'cents')::bigint END;
    IF v_cap IS NOT NULL AND (v_cap < 0 OR v_cap > 100000000) THEN RAISE EXCEPTION 'limit out of range'; END IF;
    UPDATE public.founders SET monthly_cap_cents = v_cap WHERE user_id = _founder;
  ELSIF _action = 'set_agreement_note' THEN
    UPDATE public.founders SET agreement_note = nullif(btrim(coalesce(_value->>'note', '')), '') WHERE user_id = _founder;
  ELSIF _action = 'suspend' THEN
    IF f.owner_suspended_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'repeat', true); END IF;
    UPDATE public.founders SET owner_suspended_at = _at, owner_suspended_reason = _reason WHERE user_id = _founder;
    PERFORM public.founder_notify(_founder, 'owner_suspended', 'Your Founder participation is suspended. New earnings are paused from now; everything already earned is unchanged. You can respond from your Founder dashboard.', _at, NULL);
  ELSIF _action = 'unsuspend' THEN
    IF f.owner_suspended_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_suspended'); END IF;
    UPDATE public.founders SET owner_suspended_at = NULL, owner_suspended_reason = NULL WHERE user_id = _founder;
    PERFORM public.founder_notify(_founder, 'owner_unsuspended', 'Your Founder participation is restored from now.', _at, NULL);
  ELSIF _action = 'remove' THEN
    IF f.removed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'repeat', true); END IF;
    UPDATE public.founders SET removed_at = _at, removed_reason = _reason, recognition_revoked_at = coalesce(recognition_revoked_at, _at), recognition_revoked_reason = coalesce(recognition_revoked_reason, _reason) WHERE user_id = _founder;
    PERFORM public.founder_notify(_founder, 'removed', 'You have been removed from the Founder Program. Your history and everything you earned before now are kept. You can dispute this from your Founder dashboard.', _at, NULL);
  ELSIF _action = 'restore' THEN
    IF f.removed_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_removed'); END IF;
    UPDATE public.founders SET removed_at = NULL, removed_reason = NULL, recognition_revoked_at = NULL, recognition_revoked_reason = NULL WHERE user_id = _founder;
    PERFORM public.founder_notify(_founder, 'restored', 'Your place in the Founder Program is restored from now.', _at, NULL);
  ELSE RAISE EXCEPTION 'unknown action %', _action;
  END IF;
  PERFORM public.founder_log(_actor, 'owner_' || _action, _founder::text, jsonb_build_object('reason', _reason, 'value', _value));
  RETURN jsonb_build_object('ok', true);
END $$;

-- Enrollment limit (a number, or null for unlimited) and the monthly planning budget.
CREATE FUNCTION public.founder_set_enrollment(_actor uuid, _patch jsonb, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text; v_limit integer; v_budget bigint;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'a reason is required'; END IF;
  FOR k IN SELECT jsonb_object_keys(_patch) LOOP IF k NOT IN ('enrollment_limit','monthly_budget_cents') THEN RAISE EXCEPTION 'setting % cannot be changed here', k; END IF; END LOOP;
  SELECT enrollment_limit, monthly_budget_cents INTO v_limit, v_budget FROM public.founder_program_settings FOR UPDATE;
  IF _patch ? 'enrollment_limit' THEN v_limit := CASE WHEN jsonb_typeof(_patch->'enrollment_limit') = 'number' THEN (_patch->>'enrollment_limit')::integer END; END IF;
  IF _patch ? 'monthly_budget_cents' THEN v_budget := CASE WHEN jsonb_typeof(_patch->'monthly_budget_cents') = 'number' THEN (_patch->>'monthly_budget_cents')::bigint END; END IF;
  UPDATE public.founder_program_settings SET enrollment_limit = v_limit, monthly_budget_cents = v_budget, updated_by = _actor, update_reason = _reason WHERE id;
  RETURN jsonb_build_object('ok', true, 'enrollment_limit', v_limit, 'monthly_budget_cents', v_budget);
END $$;

-- ---------- recognition: Legendary Founder badge; a removed founder shows none ----------
CREATE OR REPLACE FUNCTION public.get_profile_badges(_user_id uuid)
 RETURNS TABLE(badge text, label text, tier text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _p record; _role text; _f record;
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
  RETURN;
END $function$;

-- ---------- the individual monthly limit is honored where shares are calculated and where the books are checked ----------
CREATE OR REPLACE FUNCTION public.founder_reconcile_sale(_order_id uuid, _at timestamptz DEFAULT now()) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.founder_sale_allocations%ROWTYPE; s public.founder_program_settings%ROWTYPE; fx jsonb; v_c bigint; v_side text; v_founder uuid; v_state text; v_bps integer; v_div integer;
  v_share bigint; v_pf bigint; v_pc bigint; v_nf bigint; v_nc bigint; v_extra bigint; v_room bigint; v_rev integer; v_changed boolean := false; v_why text;
  v_bf bigint; v_bc bigint; v_sf bigint; v_sc bigint; v_left bigint; v_del timestamptz; v_rec timestamptz; v_fb text; v_cb text;
BEGIN
  SELECT * INTO a FROM public.founder_sale_allocations WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'no_allocation'; END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  fx := public.founder_order_facts(_order_id);
  v_c := CASE WHEN a.channel_eligible AND coalesce((fx->>'found')::boolean, false) THEN (fx->>'commission_cents')::bigint ELSE 0 END;
  IF NOT coalesce((fx->>'found')::boolean, false) THEN v_c := a.final_commission_cents; END IF;   -- a missing order changes nothing by itself
  v_rev := a.revision + 1; v_left := v_c / 10;                                                     -- 10% ceiling across everyone
  v_bf := a.buyer_founder_cents; v_bc := a.buyer_company_cents; v_sf := a.seller_founder_cents; v_sc := a.seller_company_cents;
  v_fb := CASE WHEN a.released_at IS NULL THEN 'pending' ELSE 'available' END; v_cb := CASE WHEN a.released_at IS NULL THEN 'provisional' ELSE 'reconciled' END;
  FOREACH v_side IN ARRAY ARRAY['seller','buyer'] LOOP
    IF v_side = 'seller' THEN v_founder := a.seller_founder_id; v_state := a.seller_state; v_bps := a.seller_bps; v_div := a.seller_divisor; v_pf := a.seller_founder_cents; v_pc := a.seller_company_cents;
    ELSE v_founder := a.buyer_founder_id; v_state := a.buyer_state; v_bps := a.buyer_bps; v_div := a.buyer_divisor; v_pf := a.buyer_founder_cents; v_pc := a.buyer_company_cents; END IF;
    v_share := CASE WHEN v_state IN ('eligible','expired_referral','founder_ineligible') THEN least(v_left, (v_c * v_bps) / (10000 * v_div)) ELSE 0 END;
    v_left := v_left - v_share;
    IF v_state = 'eligible' THEN
      IF v_share <= v_pf + v_pc THEN v_nf := least(v_share, v_pf); v_nc := v_share - v_nf;
      ELSE
        PERFORM pg_advisory_xact_lock(hashtextextended('founder_cap:' || v_founder::text, 0));
        v_extra := v_share - v_pf - v_pc;
        v_room := greatest(0, public.founder_cap_cents(v_founder) - public.founder_month_earned(v_founder, a.month));
        v_nf := v_pf + least(v_extra, v_room); v_nc := v_share - v_nf;
      END IF;
      v_why := 'over_cap';
    ELSE v_nf := 0; v_nc := v_share; v_why := CASE v_state WHEN 'expired_referral' THEN 'referral_expired' ELSE 'founder_ineligible' END;
    END IF;
    IF v_nf > v_pf THEN PERFORM public.founder_post('founder', v_founder, NULL, _order_id, v_side, 'accrual', NULL, v_fb, v_nf - v_pf, 'share of final commission', a.month, format('%s:%s:f:r%s', _order_id, v_side, v_rev));
    ELSIF v_nf < v_pf THEN PERFORM public.founder_post('founder', v_founder, NULL, _order_id, v_side, 'reversal', v_fb, NULL, v_pf - v_nf, 'final commission reduced', a.month, format('%s:%s:f:r%s', _order_id, v_side, v_rev)); END IF;
    IF v_nc > v_pc THEN PERFORM public.founder_post('company', NULL, v_founder, _order_id, v_side, 'company_contribution', NULL, v_cb, v_nc - v_pc, v_why, a.month, format('%s:%s:c:r%s', _order_id, v_side, v_rev));
    ELSIF v_nc < v_pc THEN PERFORM public.founder_post('company', NULL, v_founder, _order_id, v_side, 'company_reversal', v_cb, NULL, v_pc - v_nc, 'final commission reduced', a.month, format('%s:%s:c:r%s', _order_id, v_side, v_rev)); END IF;
    IF v_nf <> v_pf OR v_nc <> v_pc THEN v_changed := true; END IF;
    IF v_side = 'seller' THEN v_sf := v_nf; v_sc := v_nc; ELSE v_bf := v_nf; v_bc := v_nc; END IF;
  END LOOP;
  v_del := coalesce(a.delivered_at, (fx->>'delivered_at')::timestamptz);
  v_rec := a.reconciled_at;
  IF v_rec IS NULL AND coalesce((fx->>'settled')::boolean, false) THEN v_rec := greatest(_at, v_del); END IF;
  UPDATE public.founder_sale_allocations SET final_commission_cents = v_c, merch_cents = coalesce((fx->>'merch_cents')::bigint, merch_cents),
    buyer_founder_cents = v_bf, buyer_company_cents = v_bc, seller_founder_cents = v_sf, seller_company_cents = v_sc,
    delivered_at = v_del, reconciled_at = v_rec,
    release_at = coalesce(release_at, CASE WHEN v_rec IS NOT NULL THEN greatest(v_del, v_rec) + make_interval(days => s.hold_days) END),
    state = CASE WHEN coalesce((fx->>'ended')::boolean, false) OR (v_c = 0 AND a.commission_at_payment_cents > 0) THEN 'reversed' WHEN v_rec IS NOT NULL THEN 'reconciled' ELSE 'provisional' END,
    revision = CASE WHEN v_changed THEN v_rev ELSE revision END, updated_at = _at
   WHERE order_id = _order_id;
  IF v_del IS NOT NULL AND a.channel_eligible AND v_c > 0 THEN
    UPDATE public.founder_referrals SET first_sale_completed_at = v_del WHERE referred_user_id = a.seller_id AND first_sale_completed_at IS NULL AND status = 'active';
  END IF;
  RETURN CASE WHEN v_changed THEN 'changed' ELSE 'unchanged' END;
END $$;
CREATE OR REPLACE FUNCTION public.founder_integrity() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH a AS (SELECT coalesce(sum(buyer_founder_cents + seller_founder_cents), 0) f, coalesce(sum(buyer_company_cents + seller_company_cents), 0) c FROM public.founder_sale_allocations),
       l AS (SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'accrual'), 0) - coalesce(sum(amount_cents) FILTER (WHERE kind = 'reversal'), 0) f,
                    coalesce(sum(amount_cents) FILTER (WHERE kind = 'company_contribution'), 0) - coalesce(sum(amount_cents) FILTER (WHERE kind = 'company_reversal'), 0) c FROM public.founder_ledger),
       b AS (SELECT coalesce(sum(cents) FILTER (WHERE account = 'founder'), 0) f, coalesce(sum(cents) FILTER (WHERE account = 'company'), 0) c,
                    count(*) FILTER (WHERE account = 'founder' AND bucket = 'available' AND cents < 0) neg FROM public.founder_bucket_balances),
       o AS (SELECT count(*) n FROM public.founder_sale_allocations x WHERE x.buyer_founder_cents + x.buyer_company_cents + x.seller_founder_cents + x.seller_company_cents > x.final_commission_cents / 10),
       m AS (SELECT count(*) n FROM (SELECT f.user_id, x.month FROM public.founders f JOIN public.founder_sale_allocations x ON f.user_id IN (x.buyer_founder_id, x.seller_founder_id)
                                      GROUP BY f.user_id, x.month HAVING public.founder_month_earned(f.user_id, x.month) > public.founder_cap_cents(f.user_id)) q)
  SELECT jsonb_build_object('founder_sales_cents', a.f, 'founder_ledger_cents', l.f, 'company_sales_cents', a.c, 'company_ledger_cents', l.c,
    'founder_balances_cents', b.f, 'company_balances_cents', b.c, 'founders_owing', b.neg, 'sales_over_ten_percent', o.n, 'months_over_cap', m.n, 'chain', public.founder_ledger_verify(),
    'balanced', a.f = l.f AND a.c = l.c AND b.f = l.f AND b.c = l.c AND o.n = 0 AND m.n = 0 AND (public.founder_ledger_verify()->>'ok')::boolean)
  FROM a, l, b, o, m $$;

-- Everything above is reachable only by the server.
REVOKE ALL ON FUNCTION public.founder_cap_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_cap_cents(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.founder_owner_fields_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_owner_fields_guard() TO service_role;
REVOKE ALL ON FUNCTION public.founder_keep_application() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_keep_application() TO service_role;
REVOKE ALL ON FUNCTION public.founder_tell_owners(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_tell_owners(text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_tell_member(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_tell_member(uuid, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_enroll(uuid, text[], uuid[], text, bigint, integer, jsonb, uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_enroll(uuid, text[], uuid[], text, bigint, integer, jsonb, uuid, uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_apply(uuid, text[], uuid[], text, integer, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_apply(uuid, text[], uuid[], text, integer, jsonb, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_withdraw_application(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_withdraw_application(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_decide_application(uuid, uuid, text, text, text, bigint, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_decide_application(uuid, uuid, text, text, text, bigint, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_invite(uuid, uuid, text, bigint, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_invite(uuid, uuid, text, bigint, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_answer_invite(uuid, text[], uuid[], boolean, integer, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_answer_invite(uuid, text[], uuid[], boolean, integer, jsonb, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_owner_manage(uuid, uuid, text, text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_owner_manage(uuid, uuid, text, text, jsonb, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_set_enrollment(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_set_enrollment(uuid, jsonb, text) TO service_role;
