-- Dec 16 2026 (Owner-approved build): access sessions and audit, staff seller approval rule, production testing limits.
-- Adds tables and steps; replaces two existing steps (admin_set_verification_status, live_test_account_set); removes nothing.

-- ============ 1. Reason-gated access: 30-minute sessions bound to the staff member's own sign-in ============
CREATE TABLE IF NOT EXISTS public.staff_access_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL, staff_username text, staff_role text NOT NULL,
  category text NOT NULL CHECK (category IN ('private_profile','content_archive','message_review','confidential_record','investigation')),
  target_user_id uuid, target_username text, target_ref text NOT NULL,
  reason text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('granted','denied')), deny_reason text,
  auth_session_id text,
  granted_at timestamptz NOT NULL DEFAULT now(), last_activity_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz, end_reason text CHECK (end_reason IS NULL OR end_reason IN ('expired','manual','signed_out','role_removed','replaced','denied')));
CREATE INDEX IF NOT EXISTS staff_access_sessions_open_idx ON public.staff_access_sessions (staff_id, category, target_ref) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS staff_access_sessions_time_idx ON public.staff_access_sessions (granted_at DESC, id);
CREATE INDEX IF NOT EXISTS staff_access_sessions_target_idx ON public.staff_access_sessions (target_user_id);
REVOKE ALL ON public.staff_access_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_access_sessions TO authenticated;
GRANT ALL ON public.staff_access_sessions TO service_role;
ALTER TABLE public.staff_access_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads staff access sessions" ON public.staff_access_sessions;
CREATE POLICY "Owner reads staff access sessions" ON public.staff_access_sessions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.staff_code_unlocked());

-- An access record can only be closed or kept alive; who, what, why and when can never be rewritten or removed, by anyone.
CREATE OR REPLACE FUNCTION public.staff_access_sessions_keep() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Access audit records are permanent'; END IF;
  IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION 'A closed access record cannot be changed'; END IF;
  IF (NEW.id, NEW.staff_id, NEW.staff_username, NEW.staff_role, NEW.category, NEW.target_user_id, NEW.target_username, NEW.target_ref, NEW.reason, NEW.outcome, NEW.deny_reason, NEW.auth_session_id, NEW.granted_at)
     IS DISTINCT FROM (OLD.id, OLD.staff_id, OLD.staff_username, OLD.staff_role, OLD.category, OLD.target_user_id, OLD.target_username, OLD.target_ref, OLD.reason, OLD.outcome, OLD.deny_reason, OLD.auth_session_id, OLD.granted_at)
  THEN RAISE EXCEPTION 'Access audit records cannot be rewritten'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS staff_access_sessions_keep ON public.staff_access_sessions;
CREATE TRIGGER staff_access_sessions_keep BEFORE UPDATE OR DELETE ON public.staff_access_sessions FOR EACH ROW EXECUTE FUNCTION public.staff_access_sessions_keep();

ALTER TABLE public.staff_private_access_log ADD COLUMN IF NOT EXISTS session_id uuid;

CREATE OR REPLACE FUNCTION public.staff_access_minutes() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 30 $$;

-- Which staff roles may open each kind of restricted section.
CREATE OR REPLACE FUNCTION public.staff_access_role_allowed(_category text, _role text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _role IS NULL THEN false WHEN _category = 'private_profile' THEN _role IN ('owner','admin','moderator','support') ELSE _role IN ('owner','admin') END $$;

-- Opens access after a written reason. A refusal is recorded too, and returned (not raised) so the record is kept.
CREATE OR REPLACE FUNCTION public.staff_access_open(_category text, _target uuid, _target_ref text, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); r text; sid text := auth.jwt()->>'session_id'; why text := btrim(coalesce(_reason, '')); ref text := left(btrim(coalesce(_target_ref, '')), 200);
  deny text; uname text; tname text; new_id uuid; visits integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF _category IS NULL OR _category NOT IN ('private_profile','content_archive','message_review','confidential_record','investigation') OR ref = '' THEN RAISE EXCEPTION 'Unknown restricted section'; END IF;
  r := public.staff_auth_role(uid);
  SELECT username INTO uname FROM public.profiles WHERE id = uid;
  IF _target IS NOT NULL THEN SELECT username INTO tname FROM public.profiles WHERE id = _target; END IF;
  IF r IS NULL THEN deny := 'not_staff';
  ELSIF public.security_actor_active() IS NOT TRUE THEN deny := 'account_restricted';
  ELSIF NOT public.staff_access_role_allowed(_category, r) THEN deny := 'role_not_permitted';
  ELSIF _category = 'content_archive' AND NOT public.staff_code_unlocked() THEN deny := 'staff_code_required';
  ELSIF sid IS NULL OR sid = '' THEN deny := 'no_sign_in_session';
  ELSIF char_length(why) < 10 OR char_length(why) > 1000 OR why !~ '[[:alpha:]]{3}' OR char_length(regexp_replace(why, '(.)\1+', '\1', 'g')) < 6 THEN deny := 'reason_not_meaningful';
  END IF;
  IF deny IS NOT NULL THEN
    -- A flood of refusals from one account is not recorded line by line.
    IF (SELECT count(*) FROM public.staff_access_sessions WHERE staff_id = uid AND outcome = 'denied' AND granted_at > now() - interval '1 hour') < 30 THEN
      INSERT INTO public.staff_access_sessions(staff_id, staff_username, staff_role, category, target_user_id, target_username, target_ref, reason, outcome, deny_reason, auth_session_id, ended_at, end_reason)
      VALUES (uid, uname, coalesce(r, 'none'), _category, _target, tname, ref, left(why, 1000), 'denied', deny, sid, now(), 'denied');
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', deny);
  END IF;
  UPDATE public.staff_access_sessions SET ended_at = now(), end_reason = 'replaced'
   WHERE staff_id = uid AND category = _category AND target_ref = ref AND outcome = 'granted' AND ended_at IS NULL;
  INSERT INTO public.staff_access_sessions(staff_id, staff_username, staff_role, category, target_user_id, target_username, target_ref, reason, outcome, auth_session_id)
  VALUES (uid, uname, r, _category, _target, tname, ref, why, 'granted', sid) RETURNING id INTO new_id;
  SELECT count(*) INTO visits FROM public.staff_access_sessions WHERE staff_id = uid AND category = _category AND target_ref = ref AND outcome = 'granted';
  RETURN jsonb_build_object('ok', true, 'session', new_id, 'visits', visits, 'expires_at', now() + make_interval(mins => public.staff_access_minutes()), 'role', r);
END $$;

-- Is this access still open? Ends it when the 30 minutes without activity passed, the sign-in changed or the role is gone.
CREATE OR REPLACE FUNCTION public.staff_access_check(_session uuid, _touch boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); s public.staff_access_sessions; why text; cutoff timestamptz;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('active', false, 'reason', 'signed_out'); END IF;
  SELECT * INTO s FROM public.staff_access_sessions WHERE id = _session AND staff_id = uid AND outcome = 'granted' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('active', false, 'reason', 'not_found'); END IF;
  IF s.ended_at IS NOT NULL THEN RETURN jsonb_build_object('active', false, 'reason', s.end_reason); END IF;
  cutoff := s.last_activity_at + make_interval(mins => public.staff_access_minutes());
  IF s.auth_session_id IS DISTINCT FROM (auth.jwt()->>'session_id') THEN why := 'signed_out';
  ELSIF NOT public.staff_access_role_allowed(s.category, public.staff_auth_role(uid)) OR public.security_actor_active() IS NOT TRUE THEN why := 'role_removed';
  ELSIF cutoff <= now() THEN why := 'expired';
  END IF;
  IF why IS NOT NULL THEN
    UPDATE public.staff_access_sessions SET ended_at = CASE WHEN why = 'expired' THEN cutoff ELSE now() END, end_reason = why WHERE id = s.id;
    RETURN jsonb_build_object('active', false, 'reason', why);
  END IF;
  IF _touch IS NOT FALSE THEN UPDATE public.staff_access_sessions SET last_activity_at = now() WHERE id = s.id; cutoff := now() + make_interval(mins => public.staff_access_minutes()); END IF;
  RETURN jsonb_build_object('active', true, 'expires_at', cutoff, 'category', s.category, 'target_user_id', s.target_user_id, 'target_ref', s.target_ref, 'reason', s.reason);
END $$;

-- The staff member locks the section again, or signs out.
CREATE OR REPLACE FUNCTION public.staff_access_end(_session uuid, _why text DEFAULT 'manual') RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); n integer;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  UPDATE public.staff_access_sessions SET ended_at = now(), end_reason = CASE WHEN _why = 'signed_out' THEN 'signed_out' ELSE 'manual' END
   WHERE staff_id = uid AND outcome = 'granted' AND ended_at IS NULL AND (_session IS NULL OR id = _session);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;

-- Server-only: does this staff member hold open access to this member right now? Used for private pictures.
CREATE OR REPLACE FUNCTION public.staff_access_active_for(_staff uuid, _target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _staff IS NOT NULL AND _target IS NOT NULL AND EXISTS (SELECT 1 FROM public.staff_access_sessions s
    WHERE s.staff_id = _staff AND s.target_user_id = _target AND s.category = 'private_profile' AND s.outcome = 'granted' AND s.ended_at IS NULL
      AND s.last_activity_at > now() - make_interval(mins => public.staff_access_minutes())
      AND public.staff_access_role_allowed('private_profile', public.staff_auth_role(_staff))) $$;

REVOKE ALL ON FUNCTION public.staff_access_sessions_keep(), public.staff_access_minutes(), public.staff_access_role_allowed(text, text), public.staff_access_open(text, uuid, text, text),
  public.staff_access_check(uuid, boolean), public.staff_access_end(uuid, text), public.staff_access_active_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_access_open(text, uuid, text, text), public.staff_access_check(uuid, boolean), public.staff_access_end(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_access_active_for(uuid, uuid), public.staff_access_minutes() TO service_role;

-- ============ 2. Staff seller applications ============
CREATE OR REPLACE FUNCTION public.admin_set_verification_status(_target_user uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid(); _username text;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner') OR public.has_role(_caller,'moderator')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  IF _target_user = _caller THEN RAISE EXCEPTION 'You cannot change your own verification status'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff access code'; END IF;
  IF public.has_role(_target_user,'owner') AND NOT public.has_role(_caller,'owner') THEN RAISE EXCEPTION 'Only another Owner can review Owner verification'; END IF;
  -- Dec 16 2026: a staff member's seller application is decided by the Owner alone, never by a colleague.
  IF public.staff_auth_role(_target_user) IS NOT NULL AND NOT public.has_role(_caller,'owner') THEN RAISE EXCEPTION 'Only the Owner can review a staff member''s seller application'; END IF;
  IF _status NOT IN ('approved','denied','reverify_required','pending') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _target_user;

  UPDATE public.profiles
  SET verification_status = _status,
      verified_at = CASE WHEN _status = 'approved' THEN COALESCE(verified_at, now()) ELSE verified_at END,
      live_verified = CASE WHEN _status = 'approved' THEN true
                           WHEN _status IN ('denied','reverify_required') THEN false
                           ELSE live_verified END,
      seller_status = CASE
        WHEN _status = 'approved' AND seller_status IN ('pending','none') THEN 'approved'
        WHEN _status = 'denied' AND seller_status = 'pending' THEN 'denied'
        WHEN _status = 'reverify_required' AND seller_status = 'approved' THEN 'pending'
        ELSE seller_status END,
      verification_reason = _reason,
      verification_history = verification_history || jsonb_build_object(
        'event',_status,'by',_caller,'reason',_reason,'at',now()
      )
  WHERE id = _target_user;

  BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (
    _target_user, _caller,
    'verification',
    CASE _status
      WHEN 'approved' THEN '✅ Your account is verified! You can now host & sell.'
      WHEN 'denied' THEN '❌ Verification denied' || COALESCE(': ' || _reason, '')
      WHEN 'reverify_required' THEN '⚠️ Re-verification required' || COALESCE(': ' || _reason, '')
      ELSE 'Verification updated'
    END,
    '/profile'
  );
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
END;
$function$;

-- The Owner's own seller eligibility is confirmed by the system from recorded facts, never by the Owner's own approval.
-- Server-only. Facts: Owner role, real Stripe account with charges, payouts and details complete, seller agreement accepted, mailing address.
CREATE OR REPLACE FUNCTION public.owner_seller_eligibility_apply(_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.profiles; missing text[] := '{}'; stripe_ok boolean;
BEGIN
  IF NOT public.has_role(_user, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner account required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.stripe_accounts sa WHERE sa.seller_id = _user AND sa.charges_enabled IS TRUE AND sa.payouts_enabled IS TRUE AND sa.details_submitted IS TRUE) INTO stripe_ok;
  IF NOT stripe_ok THEN missing := array_append(missing, 'stripe_verification'); END IF;
  IF p.seller_agreement_accepted_at IS NULL OR coalesce(p.seller_agreement_review_required, false) THEN missing := array_append(missing, 'seller_agreement'); END IF;
  IF nullif(btrim(coalesce(p.address_line1, '')), '') IS NULL OR nullif(btrim(coalesce(p.address_zip, '')), '') IS NULL THEN missing := array_append(missing, 'mailing_address'); END IF;
  IF public.is_user_suspended(_user) OR public.account_is_deactivated(_user) THEN missing := array_append(missing, 'account_standing'); END IF;
  IF array_length(missing, 1) IS NOT NULL THEN RETURN jsonb_build_object('eligible', false, 'missing', to_jsonb(missing), 'seller_status', p.seller_status); END IF;
  IF p.seller_status IS DISTINCT FROM 'approved' THEN
    UPDATE public.profiles SET seller_status = 'approved', is_seller = true, verification_status = 'approved', verified_at = coalesce(verified_at, now()), live_verified = true,
      verification_history = verification_history || jsonb_build_object('event', 'owner_auto_eligibility', 'by', 'system', 'at', now(), 'facts', jsonb_build_array('stripe_verification','seller_agreement','mailing_address','account_standing'))
    WHERE id = _user;
    INSERT INTO public.admin_action_log(admin_id, action, target_table, target_id, subject_user_id, reason, after_state)
    VALUES (_user, 'seller.owner_auto_eligibility', 'profiles', _user, _user, 'Confirmed automatically from recorded facts; no manual self-approval', jsonb_build_object('seller_status', 'approved'));
    RETURN jsonb_build_object('eligible', true, 'changed', true, 'seller_status', 'approved');
  END IF;
  RETURN jsonb_build_object('eligible', true, 'changed', false, 'seller_status', 'approved');
END $$;
REVOKE ALL ON FUNCTION public.owner_seller_eligibility_apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_seller_eligibility_apply(uuid) TO service_role;

-- ============ 3. Restricted production testing ============
CREATE TABLE IF NOT EXISTS public.production_test_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  max_merch_cents integer NOT NULL DEFAULT 2500, max_total_cents integer NOT NULL DEFAULT 5000,
  daily_tester_cents integer NOT NULL DEFAULT 10000, overall_budget_cents integer NOT NULL DEFAULT 30000,
  updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT production_test_limits CHECK (max_merch_cents BETWEEN 50 AND 50000 AND max_total_cents BETWEEN max_merch_cents AND 100000
    AND daily_tester_cents BETWEEN max_total_cents AND 500000 AND overall_budget_cents BETWEEN daily_tester_cents AND 1000000));
INSERT INTO public.production_test_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.production_test_settings_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid NOT NULL, enabled boolean NOT NULL,
  max_merch_cents integer NOT NULL, max_total_cents integer NOT NULL, daily_tester_cents integer NOT NULL, overall_budget_cents integer NOT NULL,
  note text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.production_test_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key text NOT NULL UNIQUE,
  buyer_id uuid NOT NULL, seller_id uuid NOT NULL, kind text NOT NULL CHECK (kind IN ('marketplace','live_auction')),
  order_ids uuid[] NOT NULL, merch_cents integer NOT NULL CHECK (merch_cents >= 0), total_cents integer NOT NULL CHECK (total_cents > 0),
  released_at timestamptz, release_reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS production_test_reservations_buyer_idx ON public.production_test_reservations (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS production_test_reservations_orders_idx ON public.production_test_reservations USING gin (order_ids);
ALTER TABLE public.production_test_settings ENABLE ROW LEVEL SECURITY;             ALTER TABLE public.production_test_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.production_test_settings_history ENABLE ROW LEVEL SECURITY;     ALTER TABLE public.production_test_settings_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.production_test_reservations ENABLE ROW LEVEL SECURITY;         ALTER TABLE public.production_test_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.production_test_settings, public.production_test_settings_history, public.production_test_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.production_test_settings, public.production_test_settings_history, public.production_test_reservations TO service_role;
DROP POLICY IF EXISTS "Service manages production test settings" ON public.production_test_settings;
CREATE POLICY "Service manages production test settings" ON public.production_test_settings FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service reads production test history" ON public.production_test_settings_history;
CREATE POLICY "Service reads production test history" ON public.production_test_settings_history FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service manages production test reservations" ON public.production_test_reservations;
CREATE POLICY "Service manages production test reservations" ON public.production_test_reservations FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.production_test_history_keep() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN RAISE EXCEPTION 'Production testing history cannot be changed'; END $$;
DROP TRIGGER IF EXISTS production_test_history_keep ON public.production_test_settings_history;
CREATE TRIGGER production_test_history_keep BEFORE UPDATE OR DELETE ON public.production_test_settings_history FOR EACH ROW EXECUTE FUNCTION public.production_test_history_keep();
-- The only way the switch or a limit changes is the Owner's step below (or the server's own credential): never a direct browser write.
CREATE OR REPLACE FUNCTION public.production_test_reservations_keep() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Production test records are permanent'; END IF;
  IF (NEW.id, NEW.request_key, NEW.buyer_id, NEW.seller_id, NEW.kind, NEW.order_ids, NEW.merch_cents, NEW.total_cents, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.request_key, OLD.buyer_id, OLD.seller_id, OLD.kind, OLD.order_ids, OLD.merch_cents, OLD.total_cents, OLD.created_at)
     OR OLD.released_at IS NOT NULL THEN RAISE EXCEPTION 'Production test records cannot be rewritten'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS production_test_reservations_keep ON public.production_test_reservations;
CREATE TRIGGER production_test_reservations_keep BEFORE UPDATE OR DELETE ON public.production_test_reservations FOR EACH ROW EXECUTE FUNCTION public.production_test_reservations_keep();

-- Money a reservation counts for: a paid (or later refunded) order always counts; an unpaid one counts for 35 minutes (the unpaid hold lasts 30); a replaced or released attempt never counts.
CREATE OR REPLACE FUNCTION public.production_test_counts(r public.production_test_reservations) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT r.released_at IS NULL AND (r.created_at > now() - interval '35 minutes'
      OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = ANY (r.order_ids) AND (o.payment_status = 'paid' OR o.stripe_payment_intent_id IS NOT NULL AND o.payment_status IN ('refunded','partially_refunded')))) $$;

-- Owner only, after the personal staff code: switch, limits and the reason for the change.
CREATE OR REPLACE FUNCTION public.production_test_update(_enabled boolean, _max_merch integer, _max_total integer, _daily integer, _overall integer, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); s public.production_test_settings;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff access code' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.production_test_settings WHERE id FOR UPDATE;
  UPDATE public.production_test_settings SET enabled = coalesce(_enabled, s.enabled), max_merch_cents = coalesce(_max_merch, s.max_merch_cents), max_total_cents = coalesce(_max_total, s.max_total_cents),
    daily_tester_cents = coalesce(_daily, s.daily_tester_cents), overall_budget_cents = coalesce(_overall, s.overall_budget_cents), updated_by = uid, updated_at = now() WHERE id RETURNING * INTO s;
  INSERT INTO public.production_test_settings_history(actor_id, enabled, max_merch_cents, max_total_cents, daily_tester_cents, overall_budget_cents, note)
  VALUES (uid, s.enabled, s.max_merch_cents, s.max_total_cents, s.daily_tester_cents, s.overall_budget_cents, left(_note, 300));
  RETURN to_jsonb(s);
END $$;

-- Owner only, after the personal staff code: what is set, and how much of each limit is used.
CREATE OR REPLACE FUNCTION public.production_test_overview() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); today date := (now() AT TIME ZONE 'America/New_York')::date;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff access code' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'settings', (SELECT to_jsonb(s) FROM public.production_test_settings s WHERE id),
    'used_overall_cents', coalesce((SELECT sum(r.total_cents) FROM public.production_test_reservations r WHERE public.production_test_counts(r)), 0),
    'used_today', coalesce((SELECT jsonb_agg(jsonb_build_object('user_id', x.buyer_id, 'cents', x.cents)) FROM (
        SELECT r.buyer_id, sum(r.total_cents) cents FROM public.production_test_reservations r
        WHERE public.production_test_counts(r) AND (r.created_at AT TIME ZONE 'America/New_York')::date = today GROUP BY r.buyer_id) x), '[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(to_jsonb(h) || jsonb_build_object('actor', (SELECT username FROM public.profiles WHERE id = h.actor_id)) ORDER BY h.id DESC)
        FROM (SELECT * FROM public.production_test_settings_history ORDER BY id DESC LIMIT 30) h), '[]'::jsonb));
END $$;

-- Server-only. Decides, under one lock, whether this real test payment fits every limit, and records it. Simultaneous requests wait their turn.
CREATE OR REPLACE FUNCTION public.production_test_reserve(_buyer uuid, _seller uuid, _kind text, _order_ids uuid[], _merch integer, _total integer, _key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.production_test_settings; prior public.production_test_reservations; today date := (now() AT TIME ZONE 'America/New_York')::date; used_day bigint; used_all bigint; new_id uuid;
BEGIN
  IF _buyer IS NULL OR _seller IS NULL OR _key IS NULL OR _key = '' OR _order_ids IS NULL OR cardinality(_order_ids) = 0 OR _merch IS NULL OR _total IS NULL OR _total <= 0 OR _merch < 0
     OR _kind NOT IN ('marketplace','live_auction') THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid'); END IF;
  SELECT * INTO s FROM public.production_test_settings WHERE id FOR UPDATE;
  IF NOT FOUND OR s.enabled IS NOT TRUE THEN RETURN jsonb_build_object('ok', false, 'reason', 'disabled'); END IF;
  IF _buyer = _seller THEN RETURN jsonb_build_object('ok', false, 'reason', 'same_account'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.live_test_accounts WHERE user_id = _buyer) OR NOT EXISTS (SELECT 1 FROM public.live_test_accounts WHERE user_id = _seller)
     OR coalesce(public.staff_auth_role(_buyer), '') NOT IN ('owner','admin') OR coalesce(public.staff_auth_role(_seller), '') NOT IN ('owner','admin')
  THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_authorized'); END IF;
  -- Every order must be this buyer's unpaid order from this seller.
  IF (SELECT count(*) FROM public.orders o WHERE o.id = ANY (_order_ids) AND o.buyer_id = _buyer AND o.seller_id = _seller AND coalesce(o.payment_status, '') NOT IN ('paid','refunded','partially_refunded')) <> cardinality(_order_ids)
  THEN RETURN jsonb_build_object('ok', false, 'reason', 'orders'); END IF;
  SELECT * INTO prior FROM public.production_test_reservations WHERE request_key = _key;
  IF FOUND THEN
    IF prior.buyer_id = _buyer AND prior.seller_id = _seller AND prior.total_cents = _total AND prior.merch_cents = _merch AND prior.order_ids @> _order_ids AND prior.order_ids <@ _order_ids AND prior.released_at IS NULL
    THEN RETURN jsonb_build_object('ok', true, 'id', prior.id, 'repeat', true); END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'key_reused');
  END IF;
  -- An earlier unpaid attempt for the same orders is replaced, never counted twice.
  UPDATE public.production_test_reservations r SET released_at = now(), release_reason = 'replaced'
   WHERE r.buyer_id = _buyer AND r.released_at IS NULL AND r.order_ids && _order_ids
     AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = ANY (r.order_ids) AND o.payment_status = 'paid');
  IF _merch > s.max_merch_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'merchandise_limit', 'limit_cents', s.max_merch_cents); END IF;
  IF _total > s.max_total_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'checkout_limit', 'limit_cents', s.max_total_cents); END IF;
  SELECT coalesce(sum(r.total_cents), 0) INTO used_day FROM public.production_test_reservations r
   WHERE r.buyer_id = _buyer AND (r.created_at AT TIME ZONE 'America/New_York')::date = today AND public.production_test_counts(r);
  IF used_day + _total > s.daily_tester_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'daily_limit', 'limit_cents', s.daily_tester_cents, 'used_cents', used_day); END IF;
  SELECT coalesce(sum(r.total_cents), 0) INTO used_all FROM public.production_test_reservations r WHERE public.production_test_counts(r);
  IF used_all + _total > s.overall_budget_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'overall_budget', 'limit_cents', s.overall_budget_cents, 'used_cents', used_all); END IF;
  INSERT INTO public.production_test_reservations(request_key, buyer_id, seller_id, kind, order_ids, merch_cents, total_cents) VALUES (_key, _buyer, _seller, _kind, _order_ids, _merch, _total) RETURNING id INTO new_id;
  RETURN jsonb_build_object('ok', true, 'id', new_id, 'repeat', false);
END $$;

-- Server-only: the payment was not started after all, so its amount stops counting at once.
CREATE OR REPLACE FUNCTION public.production_test_release(_key text, _why text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n integer;
BEGIN
  UPDATE public.production_test_reservations r SET released_at = now(), release_reason = left(coalesce(_why, 'not started'), 120)
   WHERE r.request_key = _key AND r.released_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = ANY (r.order_ids) AND o.payment_status = 'paid');
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n > 0;
END $$;

REVOKE ALL ON FUNCTION public.production_test_history_keep(), public.production_test_reservations_keep(), public.production_test_counts(public.production_test_reservations),
  public.production_test_update(boolean, integer, integer, integer, integer, text), public.production_test_overview(),
  public.production_test_reserve(uuid, uuid, text, uuid[], integer, integer, text), public.production_test_release(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.production_test_update(boolean, integer, integer, integer, integer, text), public.production_test_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.production_test_reserve(uuid, uuid, text, uuid[], integer, integer, text), public.production_test_release(text, text),
  public.production_test_counts(public.production_test_reservations) TO service_role;

CREATE OR REPLACE FUNCTION public.live_test_account_set(_account text, _on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE actor_role text := public.live_test_actor_role(); target uuid; name text := btrim(coalesce(_account, '')); o record;
BEGIN
  IF actor_role IS NULL THEN RAISE EXCEPTION 'Owner or Admin access required' USING ERRCODE = '42501'; END IF;
  -- Dec 16 2026: only the Owner, after the personal staff code, authorizes or removes a production tester.
  IF actor_role <> 'owner' THEN RAISE EXCEPTION 'Only the Owner authorizes production test accounts' USING ERRCODE = '42501'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff access code' USING ERRCODE = '42501'; END IF;
  IF _on IS NULL OR name = '' THEN RAISE EXCEPTION 'Name an account'; END IF;
  IF name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT id INTO target FROM public.profiles WHERE id = name::uuid;
  ELSE
    SELECT id INTO target FROM public.profiles WHERE lower(username) = lower(ltrim(name, '@')) ORDER BY id LIMIT 1;
  END IF;
  IF target IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _on AND coalesce(public.staff_auth_role(target), '') NOT IN ('owner','admin') THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_staff'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('live_test_accounts'));
  IF _on THEN
    IF EXISTS (SELECT 1 FROM public.live_test_accounts WHERE user_id = target) THEN RETURN jsonb_build_object('ok', true, 'changed', false); END IF;
    IF (SELECT count(*) FROM public.live_test_accounts) >= 10 THEN RETURN jsonb_build_object('ok', false, 'reason', 'limit'); END IF;
    INSERT INTO public.live_test_accounts(user_id, added_by) VALUES (target, auth.uid());
  ELSE
    DELETE FROM public.live_test_accounts WHERE user_id = target;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'changed', false); END IF;
  END IF;
  INSERT INTO public.live_test_account_events(user_id, actor_id, actor_role, action) VALUES (target, auth.uid(), actor_role, CASE WHEN _on THEN 'added' ELSE 'removed' END);
  -- The Owner is told whenever an Admin changes the list; a refused notice never blocks the change.
  IF actor_role <> 'owner' THEN
    FOR o IN SELECT DISTINCT user_id FROM public.user_roles WHERE role::text = 'owner' LOOP
      BEGIN PERFORM public.notify_user(_user_id => o.user_id, _type => 'system', _category => 'account',
        _body => 'An Admin ' || CASE WHEN _on THEN 'added an account to' ELSE 'removed an account from' END || ' the real-money test account list.', _link => '/admin/test-accounts');
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('ok', true, 'changed', true);
END $function$;
