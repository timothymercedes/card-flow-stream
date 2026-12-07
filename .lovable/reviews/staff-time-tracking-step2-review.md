# Staff Time Tracking — step 2 database addition (for your approval)

Nothing in this document has been applied. Your live database is exactly as you approved it: the five time-clock record sets, still empty.

## Why a database addition is needed

Everything you asked for already works with the records you approved, except one thing: **who decides a correction to your own hours.** Today the database refuses to let you decide your own request, and nobody else is allowed to decide any request, so yours would wait forever. This addition creates the independent reviewer.

## What it adds

- **One new record set, "reviewer appointments"**: which Admin you appointed, when, and when the appointment ended. Appointments are permanent history: they can be ended, never deleted or rewritten.
- **You appoint and end reviewers.** Only an Admin who is not an Owner can be appointed. Nobody can appoint themselves.
- **What a reviewer can do:** see and decide *your* correction requests. Nothing else. They cannot see your timesheet or anyone's, cannot decide staff corrections, and lose the power the moment they stop being an Admin or you end the appointment.
- **Nobody decides their own request** — one shared rule now used for both you and the reviewer.
- **Recorded times are never touched.** An approved correction is stored beside the original clock-in and clock-out, with who decided and when.
- **A server-recorded count of staff actions per shift**, taken from the admin action history the server already keeps, shown beside the browser-reported interaction minutes so the two are never confused.
- **Reviewers are notified** when you ask for a correction (through the existing notification settings).

## What it changes

Four of the functions added with the time-clock records are replaced with versions that do the same thing plus the above (shift summary, status, request a correction, Owner decision). No other table, column, access rule, function or permission in your database is touched, and no existing row is changed. The rehearsal proves this by comparing a fingerprint of everything else before and after.

## Access to the new record set

No direct access for visitors, members or any staff, the Owner included; row security is on and forced with no rules, so only the checked functions can reach it. The internal deciding step cannot be called from a browser at all.

## Rehearsal (throwaway copy of your database structure, no live data, live database never contacted)

All **86 checks passed**, after the original 93 checks for step 1 passed again first. Separate accounts were used for the Owner, two Admins, a Moderator, Support and an ordinary member. Among them:

- The Owner must acknowledge the notice, then clocks in, takes a break, clocks out, sees their own shift and the whole company.
- The Owner cannot approve or reject their own correction.
- An Admin who was not appointed cannot see or decide it; an Admin cannot appoint themselves or see the reviewer list.
- Support and members cannot be appointed; the Owner cannot appoint themselves.
- The reviewer sees only the Owner's requests; still refused the company timesheet, staff corrections and shift details; cannot decide a staff member's request.
- The second Admin sees only their own shift.
- After approval, the Owner's originally recorded clock-in and clock-out are byte-for-byte unchanged and the record names the reviewer.
- Removing the Admin role or ending the appointment stops the power immediately; the appointment history stays and cannot be deleted or reopened.
- Recorded times, shifts and decisions cannot be changed or deleted even by the server's own privileged role.
- A browser "interaction" report creates no recorded staff action and cannot be sent for another minute, shift or person.
- Rollback returns the database exactly to today's state.

## Risks and limits

- **You choose the reviewer**, so independence rests on that choice. The record always shows who decided.
- If no reviewer is appointed, or the only one stops being an Admin, your own requests wait. The screens say so.
- If there were ever two Owners, each could decide the other's requests (neither their own).
- A reviewer could approve a wrong request; the original times and the decision stay on record permanently, and you can file a new correction.
- The server-recorded action count is evidence that specific recorded actions happened, not a measure of all work (reading, calls and planning leave no record). Hours remain clock time minus breaks only.
- Carried over from step 1, unchanged: a suspended staff member who still holds a staff role can clock in; there is no retention/export policy yet.

## Undo

`release-candidates/staff-timesheets-v2/rollback.sql` removes the reviewer record set (and its appointments) and restores the four functions exactly as they are today. Corrections already decided stay decided.

## The complete SQL

```sql
-- Staff timesheets, step 2 (NOT applied; waits for the Owner's approval): an independent reviewer for the Owner's
-- own corrections, and a server-recorded count of staff actions beside the browser-reported interaction minutes.
-- Adds one table and seven functions, and replaces four functions added by step 1 (0137). Changes no other table,
-- policy, function or grant, and no recorded time.

-- Who may decide the Owner's correction requests. Appointments are kept; ending one only stamps when and by whom.
CREATE TABLE public.staff_time_reviewers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reviewer_id uuid NOT NULL,
  appointed_by uuid NOT NULL,
  appointed_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid,
  CHECK (reviewer_id <> appointed_by)
);
CREATE UNIQUE INDEX staff_time_reviewers_one_active ON public.staff_time_reviewers (reviewer_id) WHERE ended_at IS NULL;
REVOKE ALL ON public.staff_time_reviewers FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_time_reviewers TO service_role;
ALTER TABLE public.staff_time_reviewers ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_reviewers FORCE ROW LEVEL SECURITY;

CREATE FUNCTION public.staff_time_reviewer_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'Timesheet records cannot be removed'; END IF;
  IF OLD.ended_at IS NOT NULL OR NEW.id IS DISTINCT FROM OLD.id OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id OR NEW.appointed_by IS DISTINCT FROM OLD.appointed_by
     OR NEW.appointed_at IS DISTINCT FROM OLD.appointed_at THEN RAISE EXCEPTION 'A reviewer appointment cannot be rewritten'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_time_guard_row BEFORE UPDATE OR DELETE ON public.staff_time_reviewers FOR EACH ROW EXECUTE FUNCTION public.staff_time_reviewer_guard();
CREATE TRIGGER staff_time_guard_truncate BEFORE TRUNCATE ON public.staff_time_reviewers FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_reviewer_guard();

-- A reviewer is an appointed Admin who is not an Owner. Losing the Admin role ends the power at once.
CREATE FUNCTION public.staff_time_is_reviewer(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _uid IS NOT NULL AND public.has_role(_uid, 'admin'::public.app_role) AND NOT public.has_role(_uid, 'owner'::public.app_role)
    AND EXISTS (SELECT 1 FROM public.staff_time_reviewers r WHERE r.reviewer_id = _uid AND r.ended_at IS NULL) $$;

-- Step 1's shift summary plus `recorded_actions`: how many staff actions the server itself wrote to the admin action
-- history during the shift. The interaction minutes are reported by the staff member's own browser and prove nothing.
CREATE OR REPLACE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'recorded_actions', CASE WHEN s.from_correction THEN 0 ELSE (SELECT count(*) FROM public.admin_action_log l WHERE l.admin_id = s.staff_id AND l.created_at >= s.clock_in AND l.created_at <= coalesce(s.clock_out, now())) END,
    'pending_correction', EXISTS (SELECT 1 FROM public.staff_time_corrections c WHERE c.shift_id = s.id AND c.status = 'pending')) $$;

CREATE OR REPLACE FUNCTION public.staff_time_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; s public.staff_shifts; b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_time_role(uid);
  IF r IS NULL THEN RETURN jsonb_build_object('is_staff', false); END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  SELECT * INTO b FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL;
  RETURN jsonb_build_object('is_staff', true, 'role', r, 'is_owner', r = 'owner', 'policy_version', public.staff_time_policy_version(),
    'acknowledged', EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()),
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now(),
    'is_reviewer', public.staff_time_is_reviewer(uid),
    -- Told to the Owner only: whether anyone can currently decide their own corrections.
    'has_reviewer', CASE WHEN r = 'owner' THEN EXISTS (SELECT 1 FROM public.staff_time_reviewers v WHERE v.ended_at IS NULL AND public.staff_time_is_reviewer(v.reviewer_id)) END);
END $$;

-- Same checks as step 1; when the Owner is the one asking, the appointed reviewers are told.
CREATE OR REPLACE FUNCTION public.staff_time_request_correction(_shift uuid, _clock_in timestamptz, _clock_out timestamptz, _reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); s public.staff_shifts; cid uuid; v uuid;
BEGIN
  IF length(btrim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Explain the correction in a sentence'; END IF;
  IF _clock_in IS NULL OR _clock_out IS NULL OR _clock_out <= _clock_in THEN RAISE EXCEPTION 'The end must be after the start'; END IF;
  IF _clock_out > now() + interval '1 minute' THEN RAISE EXCEPTION 'A correction cannot be in the future'; END IF;
  IF _clock_out - _clock_in > interval '24 hours' THEN RAISE EXCEPTION 'A shift cannot be longer than 24 hours'; END IF;
  IF _shift IS NOT NULL THEN
    SELECT * INTO s FROM public.staff_shifts WHERE id = _shift AND staff_id = uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'That shift is not yours'; END IF;
    IF s.clock_out IS NULL THEN RAISE EXCEPTION 'Clock out before asking for a correction'; END IF;
    IF EXISTS (SELECT 1 FROM public.staff_time_corrections WHERE shift_id = _shift AND status = 'pending') THEN RAISE EXCEPTION 'A correction for this shift is already waiting'; END IF;
  END IF;
  INSERT INTO public.staff_time_corrections(shift_id, staff_id, original_clock_in, original_clock_out, requested_clock_in, requested_clock_out, reason)
  VALUES (_shift, uid, coalesce(s.adjusted_clock_in, s.clock_in), coalesce(s.adjusted_clock_out, s.clock_out), _clock_in, _clock_out, btrim(_reason)) RETURNING id INTO cid;
  IF public.has_role(uid, 'owner'::public.app_role) THEN
    FOR v IN SELECT reviewer_id FROM public.staff_time_reviewers WHERE ended_at IS NULL AND public.staff_time_is_reviewer(reviewer_id) LOOP
      PERFORM public.notify_user(_user_id => v, _type => 'timesheet', _category => 'account', _body => 'The Owner asked for a timesheet correction that needs your independent review.', _link => '/admin/timesheet');
    END LOOP;
  END IF;
  RETURN cid;
END $$;

-- The one place a correction is decided. Never callable from the browser: the two functions below check who is
-- deciding first. The requester can never be the decider, and recorded clock times are never touched.
CREATE FUNCTION public.staff_time_apply_decision(_correction uuid, _approve boolean, _note text, _decider uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.staff_time_corrections; sid uuid;
BEGIN
  IF _decider IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO c FROM public.staff_time_corrections WHERE id = _correction FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Correction not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || c.staff_id::text, 0));
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'This correction was already decided'; END IF;
  IF c.staff_id = _decider THEN RAISE EXCEPTION 'You cannot decide your own correction'; END IF;
  IF NOT coalesce(_approve, false) AND length(btrim(coalesce(_note, ''))) < 5 THEN RAISE EXCEPTION 'Say why the correction is rejected'; END IF;
  IF _approve THEN
    IF EXISTS (SELECT 1 FROM public.staff_shifts o WHERE o.staff_id = c.staff_id AND o.id IS DISTINCT FROM c.shift_id
       AND coalesce(o.adjusted_clock_in, o.clock_in) < c.requested_clock_out AND coalesce(o.adjusted_clock_out, o.clock_out, now()) > c.requested_clock_in) THEN
      RAISE EXCEPTION 'The corrected times overlap another shift';
    END IF;
    IF c.shift_id IS NULL THEN
      INSERT INTO public.staff_shifts(staff_id, staff_role, clock_in, clock_out, adjusted_clock_in, adjusted_clock_out, adjusted_by, from_correction)
      VALUES (c.staff_id, coalesce(public.staff_time_role(c.staff_id), 'former staff'), c.requested_clock_in, c.requested_clock_out, c.requested_clock_in, c.requested_clock_out, c.id, true) RETURNING id INTO sid;
    ELSE
      UPDATE public.staff_shifts SET adjusted_clock_in = c.requested_clock_in, adjusted_clock_out = c.requested_clock_out, adjusted_by = c.id WHERE id = c.shift_id;
      sid := c.shift_id;
    END IF;
  END IF;
  UPDATE public.staff_time_corrections SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = _decider, decided_at = now(), decision_note = nullif(btrim(coalesce(_note, '')), ''),
    shift_id = coalesce(shift_id, sid) WHERE id = c.id;
  PERFORM public.notify_user(_user_id => c.staff_id, _type => 'timesheet', _category => 'account',
    _body => CASE WHEN _approve THEN 'Your timesheet correction was approved.' ELSE 'Your timesheet correction was not approved. Open your timesheet to see why.' END, _link => '/admin/timesheet');
  RETURN jsonb_build_object('ok', true, 'shift_id', sid);
END $$;

CREATE OR REPLACE FUNCTION public.owner_time_decide(_correction uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner();
BEGIN
  RETURN public.staff_time_apply_decision(_correction, _approve, _note, uid);
END $$;

-- ---- the independent reviewer: the Owner's correction requests and nothing else -------------------------
CREATE FUNCTION public.staff_time_review_queue() RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT public.staff_time_is_reviewer(uid) THEN RAISE EXCEPTION 'Reviewer access required'; END IF;
  RETURN QUERY SELECT to_jsonb(c) FROM public.staff_time_corrections c
    WHERE public.has_role(c.staff_id, 'owner'::public.app_role) AND c.staff_id <> uid ORDER BY c.created_at DESC LIMIT 100;
END $$;

CREATE FUNCTION public.staff_time_review_decide(_correction uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); who uuid;
BEGIN
  IF NOT public.staff_time_is_reviewer(uid) THEN RAISE EXCEPTION 'Reviewer access required'; END IF;
  SELECT staff_id INTO who FROM public.staff_time_corrections WHERE id = _correction;
  IF who IS NULL THEN RAISE EXCEPTION 'Correction not found'; END IF;
  IF NOT public.has_role(who, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner decides staff corrections'; END IF;
  RETURN public.staff_time_apply_decision(_correction, _approve, _note, uid);
END $$;

-- ---- Owner: appoint or end a reviewer ---------------------------------------------------------------
CREATE FUNCTION public.owner_time_reviewers() RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT to_jsonb(r) || jsonb_build_object('staff_id', r.reviewer_id, 'active', r.ended_at IS NULL AND public.staff_time_is_reviewer(r.reviewer_id))
    FROM public.staff_time_reviewers r ORDER BY r.appointed_at DESC LIMIT 100;
END $$;

CREATE FUNCTION public.owner_time_set_reviewer(_user uuid, _active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner();
BEGIN
  IF _user IS NULL THEN RAISE EXCEPTION 'Staff member not found'; END IF;
  IF coalesce(_active, false) THEN
    IF _user = uid OR public.has_role(_user, 'owner'::public.app_role) THEN RAISE EXCEPTION 'An Owner cannot review Owner corrections'; END IF;
    IF NOT public.has_role(_user, 'admin'::public.app_role) THEN RAISE EXCEPTION 'The reviewer must be an Admin'; END IF;
    INSERT INTO public.staff_time_reviewers(reviewer_id, appointed_by) VALUES (_user, uid) ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.staff_time_reviewers SET ended_at = now(), ended_by = uid WHERE reviewer_id = _user AND ended_at IS NULL;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.staff_time_reviewer_guard(), public.staff_time_is_reviewer(uuid), public.staff_time_apply_decision(uuid, boolean, text, uuid), public.staff_time_review_queue(),
  public.staff_time_review_decide(uuid, boolean, text), public.owner_time_reviewers(), public.owner_time_set_reviewer(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_time_review_queue(), public.staff_time_review_decide(uuid, boolean, text), public.owner_time_reviewers(), public.owner_time_set_reviewer(uuid, boolean) TO authenticated, service_role;
```
