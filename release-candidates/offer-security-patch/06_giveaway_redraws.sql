-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 6 of 10: Giveaway redraws. Needs part 3 (the winner guard and winner record).
-- Owner decision, Dec 8 2026: only the Owner and specifically authorised Admins may approve a redraw. A host
-- may ask, with a documented reason, but can never approve their own request, pick a winner or overwrite the
-- original result. The replacement is drawn by the database at random.
--
-- Adds two small record tables (kept for good; undoing this part never deletes them):
--   giveaway_redraw_approvers — the Admins the Owner has authorised, with who granted and who withdrew it.
--   giveaway_redraw_requests  — one row per request: the original winner, the reason, who asked, who decided,
--                               when, the replacement winner, the cancelled prize order and the notices sent.
-- No browser can write either table; every change goes through the functions below, and a request row can
-- never be deleted or have its original winner, reason or requester rewritten — by anyone.
CREATE TABLE IF NOT EXISTS public.giveaway_redraw_approvers (
  user_id uuid PRIMARY KEY,
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid,
  revoked_at timestamptz
);
REVOKE ALL ON public.giveaway_redraw_approvers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.giveaway_redraw_approvers TO authenticated;
GRANT ALL ON public.giveaway_redraw_approvers TO service_role;
ALTER TABLE public.giveaway_redraw_approvers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner or the admin concerned reads redraw approvers" ON public.giveaway_redraw_approvers;
CREATE POLICY "Owner or the admin concerned reads redraw approvers" ON public.giveaway_redraw_approvers FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::public.app_role));

CREATE TABLE IF NOT EXISTS public.giveaway_redraw_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL,
  stream_id uuid,
  host_id uuid NOT NULL,
  prize_label text,
  requested_by uuid NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN ('winner_ineligible','winner_unreachable','winner_declined','duplicate_or_fake_account','rules_violation','technical_error')),
  reason_detail text NOT NULL CHECK (length(btrim(reason_detail)) BETWEEN 20 AND 1000),
  original_winner_id uuid NOT NULL,
  original_winner_username text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','withdrawn')),
  decided_by uuid,
  decided_as text,
  decided_at timestamptz,
  decision_note text,
  replacement_winner_id uuid,
  replacement_winner_username text,
  eligible_entrants integer,
  cancelled_prize_order_id uuid,
  notifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS giveaway_redraw_one_pending ON public.giveaway_redraw_requests(giveaway_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS giveaway_redraw_by_giveaway ON public.giveaway_redraw_requests(giveaway_id, created_at);
REVOKE ALL ON public.giveaway_redraw_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.giveaway_redraw_requests TO authenticated;
GRANT ALL ON public.giveaway_redraw_requests TO service_role;
ALTER TABLE public.giveaway_redraw_requests ENABLE ROW LEVEL SECURITY;

-- Who may approve: the Owner, or an Admin the Owner has authorised and not since withdrawn.
CREATE OR REPLACE FUNCTION public.giveaway_redraw_can_approve(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _user_id IS NOT NULL AND (
    public.has_role(_user_id, 'owner'::public.app_role)
    OR (public.has_role(_user_id, 'admin'::public.app_role)
        AND EXISTS (SELECT 1 FROM public.giveaway_redraw_approvers a WHERE a.user_id = _user_id AND a.revoked_at IS NULL)))
$$;
REVOKE ALL ON FUNCTION public.giveaway_redraw_can_approve(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.giveaway_redraw_can_approve(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Host, original winner and approvers read redraw requests" ON public.giveaway_redraw_requests;
CREATE POLICY "Host, original winner and approvers read redraw requests" ON public.giveaway_redraw_requests FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR host_id = auth.uid() OR original_winner_id = auth.uid() OR public.giveaway_redraw_can_approve(auth.uid()));

-- The record itself: never deleted, and what was asked is never rewritten — for every writer, staff and the
-- trusted server role included.
CREATE OR REPLACE FUNCTION public.giveaway_redraw_requests_keep() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Redraw records are permanent and cannot be deleted' USING ERRCODE = '42501'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.giveaway_id IS DISTINCT FROM OLD.giveaway_id OR NEW.host_id IS DISTINCT FROM OLD.host_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.reason_detail IS DISTINCT FROM OLD.reason_detail OR NEW.original_winner_id IS DISTINCT FROM OLD.original_winner_id
     OR NEW.original_winner_username IS DISTINCT FROM OLD.original_winner_username OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'The original winner, reason and requester of a redraw request cannot be rewritten' USING ERRCODE = '42501';
  END IF;
  IF OLD.status <> 'pending' AND (to_jsonb(NEW) - 'notifications') IS DISTINCT FROM (to_jsonb(OLD) - 'notifications') THEN
    RAISE EXCEPTION 'A decided redraw request cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.giveaway_redraw_requests_keep() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_giveaway_redraw_requests_keep ON public.giveaway_redraw_requests;
CREATE TRIGGER a_giveaway_redraw_requests_keep BEFORE UPDATE OR DELETE ON public.giveaway_redraw_requests FOR EACH ROW EXECUTE FUNCTION public.giveaway_redraw_requests_keep();

-- Owner only: authorise an Admin to approve redraws, or withdraw that authorisation. Each change is recorded.
CREATE OR REPLACE FUNCTION public.set_giveaway_redraw_approver(_user_id uuid, _allowed boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _me uuid := auth.uid();
BEGIN
  IF _me IS NULL OR NOT public.has_role(_me, 'owner'::public.app_role) THEN
    RAISE EXCEPTION 'Only the Owner can decide who may approve giveaway redraws' USING ERRCODE = '42501';
  END IF;
  IF _allowed AND NOT public.has_role(_user_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an Admin can be authorised to approve giveaway redraws';
  END IF;
  IF _allowed THEN
    INSERT INTO public.giveaway_redraw_approvers(user_id, granted_by) VALUES (_user_id, _me)
    ON CONFLICT (user_id) DO UPDATE SET granted_by = _me, granted_at = now(), revoked_by = NULL, revoked_at = NULL
      WHERE public.giveaway_redraw_approvers.revoked_at IS NOT NULL;
  ELSE
    UPDATE public.giveaway_redraw_approvers SET revoked_by = _me, revoked_at = now() WHERE user_id = _user_id AND revoked_at IS NULL;
  END IF;
  INSERT INTO public.audit_log(event_type, actor_id, target_id, metadata)
  VALUES (CASE WHEN _allowed THEN 'giveaway_redraw_approver_granted' ELSE 'giveaway_redraw_approver_revoked' END, _me, _user_id, jsonb_build_object('by', _me));
  RETURN jsonb_build_object('ok', true, 'user_id', _user_id, 'allowed', _allowed);
END $$;
REVOKE ALL ON FUNCTION public.set_giveaway_redraw_approver(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_giveaway_redraw_approver(uuid, boolean) TO authenticated, service_role;

-- A notice that can never undo the step it reports; returns what was recorded for the request's history.
CREATE OR REPLACE FUNCTION public.giveaway_redraw_notice(_user_id uuid, _type text, _about text, _body text, _link text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF _user_id IS NULL THEN RETURN NULL; END IF;
  BEGIN
    _id := public.notify_user(_user_id => _user_id, _type => _type, _category => 'live', _body => left(_body, 480), _link => _link);
  EXCEPTION WHEN OTHERS THEN _id := NULL; END;
  RETURN jsonb_build_object('to', _user_id, 'about', _about, 'notification_id', _id, 'delivered', _id IS NOT NULL, 'at', now());
END $$;
REVOKE ALL ON FUNCTION public.giveaway_redraw_notice(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- Host: ask for a redraw. Nothing about the giveaway changes; the winner on record stays the winner.
CREATE OR REPLACE FUNCTION public.request_giveaway_redraw(_giveaway_id uuid, _reason_code text, _reason_detail text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _g public.giveaways%ROWTYPE; _me uuid := auth.uid(); _id uuid; _notes jsonb := '[]'::jsonb; _n jsonb; _staff record;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to request a redraw' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _g FROM public.giveaways WHERE id = _giveaway_id FOR UPDATE;
  IF _g.id IS NULL THEN RAISE EXCEPTION 'Giveaway not found'; END IF;
  IF _g.seller_id <> _me THEN RAISE EXCEPTION 'Only the host of this giveaway can request a redraw' USING ERRCODE = '42501'; END IF;
  IF _g.winner_id IS NULL OR _g.status <> 'complete' THEN RAISE EXCEPTION 'A redraw can only be requested after a winner has been drawn'; END IF;
  IF _reason_code IS NULL OR _reason_code NOT IN ('winner_ineligible','winner_unreachable','winner_declined','duplicate_or_fake_account','rules_violation','technical_error') THEN
    RAISE EXCEPTION 'Choose one of the listed redraw reasons';
  END IF;
  IF _reason_detail IS NULL OR length(btrim(_reason_detail)) < 20 THEN RAISE EXCEPTION 'Explain the reason in at least 20 characters'; END IF;
  IF length(btrim(_reason_detail)) > 1000 THEN RAISE EXCEPTION 'The explanation can be at most 1,000 characters'; END IF;
  IF EXISTS (SELECT 1 FROM public.giveaway_redraw_requests r WHERE r.giveaway_id = _g.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'A redraw request for this giveaway is already waiting for a decision';
  END IF;
  INSERT INTO public.giveaway_redraw_requests(giveaway_id, stream_id, host_id, prize_label, requested_by, reason_code, reason_detail, original_winner_id, original_winner_username)
  VALUES (_g.id, _g.stream_id, _g.seller_id, _g.prize_label, _me, _reason_code, btrim(_reason_detail), _g.winner_id, _g.winner_username)
  RETURNING id INTO _id;
  FOR _staff IN SELECT DISTINCT ur.user_id FROM public.user_roles ur
                 WHERE ur.user_id <> _me AND ur.role IN ('owner'::public.app_role, 'admin'::public.app_role) AND public.giveaway_redraw_can_approve(ur.user_id) LOOP
    _n := public.giveaway_redraw_notice(_staff.user_id, 'giveaway', 'request_received',
            format('A host asked for a giveaway redraw ("%s"). It needs a decision.', coalesce(_g.prize_label, 'Prize')), '/admin/giveaway-redraws');
    IF _n IS NOT NULL THEN _notes := _notes || _n; END IF;
  END LOOP;
  UPDATE public.giveaway_redraw_requests SET notifications = _notes WHERE id = _id;
  INSERT INTO public.audit_log(event_type, actor_id, target_id, stream_id, metadata)
  VALUES ('giveaway_redraw_requested', _me, _g.winner_id, _g.stream_id,
          jsonb_build_object('request_id', _id, 'giveaway_id', _g.id, 'reason_code', _reason_code, 'original_winner_id', _g.winner_id));
  RETURN jsonb_build_object('ok', true, 'request_id', _id);
END $$;
REVOKE ALL ON FUNCTION public.request_giveaway_redraw(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_giveaway_redraw(uuid, text, text) TO authenticated, service_role;

-- Owner or an authorised Admin: decline, or approve and let the database draw the replacement.
CREATE OR REPLACE FUNCTION public.decide_giveaway_redraw(_request_id uuid, _approve boolean, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.giveaway_redraw_requests%ROWTYPE; _g public.giveaways%ROWTYPE; _me uuid := auth.uid();
        _as text; _winner uuid; _name text; _n int; _order uuid; _ostatus text; _shipped boolean; _notes jsonb; _x jsonb; _gid uuid;
BEGIN
  IF _me IS NULL OR NOT public.giveaway_redraw_can_approve(_me) THEN
    RAISE EXCEPTION 'Only the Owner or an Admin the Owner has authorised can decide a giveaway redraw' USING ERRCODE = '42501';
  END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'Choose approve or decline'; END IF;
  IF _note IS NULL OR length(btrim(_note)) < 10 THEN RAISE EXCEPTION 'Add a decision note of at least 10 characters'; END IF;
  SELECT giveaway_id INTO _gid FROM public.giveaway_redraw_requests WHERE id = _request_id;
  IF _gid IS NULL THEN RAISE EXCEPTION 'Redraw request not found'; END IF;
  -- Same lock order as drawing: the giveaway first, then the request.
  SELECT * INTO _g FROM public.giveaways WHERE id = _gid FOR UPDATE;
  SELECT * INTO _r FROM public.giveaway_redraw_requests WHERE id = _request_id FOR UPDATE;
  IF _r.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_decided', 'status', _r.status); END IF;
  IF _me IN (_r.requested_by, _r.host_id, _r.original_winner_id)
     OR EXISTS (SELECT 1 FROM public.giveaway_entries e WHERE e.giveaway_id = _r.giveaway_id AND e.user_id = _me) THEN
    RAISE EXCEPTION 'You cannot decide a redraw for a giveaway you hosted, requested, entered or won' USING ERRCODE = '42501';
  END IF;
  _as := CASE WHEN public.has_role(_me, 'owner'::public.app_role) THEN 'owner' ELSE 'authorised_admin' END;
  _notes := _r.notifications;

  IF NOT _approve THEN
    _x := public.giveaway_redraw_notice(_r.requested_by, 'giveaway', 'declined',
            format('Your redraw request for "%s" was declined. The original winner stands.', coalesce(_r.prize_label, 'Prize')), NULL);
    IF _x IS NOT NULL THEN _notes := _notes || _x; END IF;
    UPDATE public.giveaway_redraw_requests SET status = 'declined', decided_by = _me, decided_as = _as, decided_at = now(),
           decision_note = btrim(_note), notifications = _notes WHERE id = _r.id;
    INSERT INTO public.audit_log(event_type, actor_id, target_id, stream_id, metadata)
    VALUES ('giveaway_redraw_declined', _me, _r.original_winner_id, _r.stream_id, jsonb_build_object('request_id', _r.id, 'giveaway_id', _r.giveaway_id, 'decided_as', _as));
    RETURN jsonb_build_object('ok', true, 'status', 'declined');
  END IF;

  IF _g.id IS NULL THEN RAISE EXCEPTION 'This giveaway no longer exists'; END IF;
  IF _g.winner_id IS DISTINCT FROM _r.original_winner_id THEN
    RAISE EXCEPTION 'The winner on record is no longer the one this request was made about';
  END IF;
  -- A prize already on its way cannot be taken back by a redraw. An unshipped prize order is cancelled, not deleted.
  IF to_regclass('public.giveaway_prize_orders') IS NOT NULL THEN
    EXECUTE 'SELECT p.order_id, o.status, (o.status IN (''shipped'',''delivered'') OR o.tracking_number IS NOT NULL OR o.shipped_at IS NOT NULL OR o.label_purchased_at IS NOT NULL)
               FROM public.giveaway_prize_orders p JOIN public.orders o ON o.id = p.order_id
              WHERE p.giveaway_id = $1 AND p.superseded_at IS NULL FOR UPDATE OF p, o' INTO _order, _ostatus, _shipped USING _g.id;
    IF _order IS NOT NULL THEN
      IF _shipped THEN RAISE EXCEPTION 'The prize has already been sent to the original winner, so a redraw is no longer possible'; END IF;
      IF _ostatus <> 'cancelled' THEN UPDATE public.orders SET status = 'cancelled' WHERE id = _order; END IF;
      EXECUTE 'UPDATE public.giveaway_prize_orders SET superseded_at = now(), superseded_by_request = $2 WHERE giveaway_id = $1 AND superseded_at IS NULL' USING _g.id, _r.id;
    END IF;
  END IF;
  -- Random replacement among the people who really entered: never the host, the original winner, or anyone a
  -- previous redraw already replaced.
  SELECT count(*) INTO _n FROM (SELECT DISTINCT e.user_id FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id
      AND e.user_id NOT IN (_g.seller_id, _r.original_winner_id)
      AND NOT EXISTS (SELECT 1 FROM public.giveaway_redraw_requests p WHERE p.giveaway_id = _g.id AND p.status = 'approved' AND p.original_winner_id = e.user_id)) x;
  SELECT x.user_id INTO _winner FROM (SELECT DISTINCT e.user_id FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id
      AND e.user_id NOT IN (_g.seller_id, _r.original_winner_id)
      AND NOT EXISTS (SELECT 1 FROM public.giveaway_redraw_requests p WHERE p.giveaway_id = _g.id AND p.status = 'approved' AND p.original_winner_id = e.user_id)) x
   ORDER BY gen_random_uuid() LIMIT 1;
  IF _winner IS NOT NULL THEN
    SELECT coalesce(p.username, (SELECT e.username FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id AND e.user_id = _winner LIMIT 1))
      INTO _name FROM (SELECT 1) one LEFT JOIN public.profiles p ON p.id = _winner;
  END IF;
  -- The winner guard's permanent record (part 3) writes the earlier and the new winner to the audit log here.
  UPDATE public.giveaways SET winner_id = _winner, winner_username = _name, drawn_at = now() WHERE id = _g.id;

  _x := public.giveaway_redraw_notice(_r.original_winner_id, 'giveaway', 'original_winner',
          format('PullBid Live approved a redraw of the giveaway "%s". You are no longer the winner; contact Support if you believe this is a mistake.', coalesce(_r.prize_label, 'Prize')), '/support');
  IF _x IS NOT NULL THEN _notes := _notes || _x; END IF;
  _x := public.giveaway_redraw_notice(_winner, 'giveaway_win', 'replacement_winner',
          format('You won "%s" in a giveaway redraw approved by PullBid Live.', coalesce(_r.prize_label, 'Prize')), '/orders');
  IF _x IS NOT NULL THEN _notes := _notes || _x; END IF;
  _x := public.giveaway_redraw_notice(_r.requested_by, 'giveaway', 'approved',
          CASE WHEN _winner IS NULL THEN format('Your redraw request for "%s" was approved, but nobody else had entered, so there is no replacement winner.', coalesce(_r.prize_label, 'Prize'))
               ELSE format('Your redraw request for "%s" was approved. The new winner is @%s.', coalesce(_r.prize_label, 'Prize'), coalesce(_name, 'member')) END, NULL);
  IF _x IS NOT NULL THEN _notes := _notes || _x; END IF;

  UPDATE public.giveaway_redraw_requests SET status = 'approved', decided_by = _me, decided_as = _as, decided_at = now(),
         decision_note = btrim(_note), replacement_winner_id = _winner, replacement_winner_username = _name,
         eligible_entrants = _n, cancelled_prize_order_id = _order, notifications = _notes WHERE id = _r.id;
  INSERT INTO public.audit_log(event_type, actor_id, target_id, stream_id, metadata)
  VALUES ('giveaway_redraw_approved', _me, _winner, _r.stream_id,
          jsonb_build_object('request_id', _r.id, 'giveaway_id', _r.giveaway_id, 'decided_as', _as, 'original_winner_id', _r.original_winner_id,
                             'replacement_winner_id', _winner, 'eligible_entrants', _n, 'cancelled_prize_order_id', _order));
  RETURN jsonb_build_object('ok', true, 'status', 'approved', 'replacement_winner_id', _winner, 'replacement_winner_username', _name, 'eligible_entrants', _n);
END $$;
REVOKE ALL ON FUNCTION public.decide_giveaway_redraw(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_giveaway_redraw(uuid, boolean, text) TO authenticated, service_role;

-- Host: take back a request that has not been decided. The row stays on record as withdrawn.
CREATE OR REPLACE FUNCTION public.withdraw_giveaway_redraw(_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.giveaway_redraw_requests%ROWTYPE; _me uuid := auth.uid();
BEGIN
  SELECT * INTO _r FROM public.giveaway_redraw_requests WHERE id = _request_id FOR UPDATE;
  IF _r.id IS NULL THEN RAISE EXCEPTION 'Redraw request not found'; END IF;
  IF _me IS NULL OR _r.requested_by <> _me THEN RAISE EXCEPTION 'Only the member who made this request can withdraw it' USING ERRCODE = '42501'; END IF;
  IF _r.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_decided', 'status', _r.status); END IF;
  UPDATE public.giveaway_redraw_requests SET status = 'withdrawn', decided_by = _me, decided_as = 'requester', decided_at = now() WHERE id = _r.id;
  INSERT INTO public.audit_log(event_type, actor_id, target_id, stream_id, metadata)
  VALUES ('giveaway_redraw_withdrawn', _me, _r.original_winner_id, _r.stream_id, jsonb_build_object('request_id', _r.id, 'giveaway_id', _r.giveaway_id));
  RETURN jsonb_build_object('ok', true, 'status', 'withdrawn');
END $$;
REVOKE ALL ON FUNCTION public.withdraw_giveaway_redraw(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_giveaway_redraw(uuid) TO authenticated, service_role;
