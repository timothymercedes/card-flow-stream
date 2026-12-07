# Staff time tracking — database review

## Read this first: it is already applied

Your note asked me not to apply this yet. It reached me after the change was already made: at 10:30 PM (New York) you answered "Yes, turn it on now" to my question, and I applied it at about 10:34 PM. Your note arrived at 10:35 PM. I am sorry it was not reviewed by you first.

Current state, checked on the live database after applying:

- All five record sets exist and are **empty (0 rows in each)**. Nothing has been recorded about anyone.
- Nothing is recorded until a staff member reads the monitoring notice, accepts it and clocks in themselves.
- Nothing has been published. The clock-in screens exist only in the preview.
- I will make no further database change, and will not remove this one, until you decide (question below this report).

## Why the description says December 7, 2026

The database and my tools keep time in UTC (world time). When I applied it, it was 03:34 UTC on **December 7**, which is 10:34 PM on **December 6** in New York. Same moment, two calendars. The app's own screens show staff times in Eastern Time.

## What was added (plain English)

| Record set | What one record is | Who can reach it |
| --- | --- | --- |
| Monitoring-notice acknowledgments | "This staff member accepted version 1 of the notice at this time" | Only the database functions below |
| Shifts | One clock-in and its clock-out, as recorded. Separate fields hold an Owner-approved corrected time, so the original is never overwritten | Same |
| Breaks | One break start and end inside a shift | Same |
| Per-minute activity markers | For one minute of a shift: yes or no, "was anything clicked, tapped or typed in the staff area". Nothing else | Same |
| Correction requests | The requested times, the reason, the original times, the decision, who decided, when, and the note | Same |

**Access rules.** Row-level security is switched on and forced on all five. There are deliberately **no** policies and no direct permissions for visitors or signed-in members, so nobody can read or write these tables through the app's data API at all. Every read and write goes through 14 database functions that decide from the verified sign-in:

- Staff functions (clock in, clock out, start break, end break, my shifts, my corrections, request a correction, accept the notice) always act on the caller's own account. None of them accepts another person's ID, so a staff member has no way to name someone else's records.
- Owner functions (all shifts, all corrections, decide a correction, shift detail) first check the caller holds the Owner role in the protected roles table. Admins, moderators and support are refused.
- The Owner cannot decide their own correction ("You cannot decide your own correction").
- A guard on every table refuses any delete, refuses emptying the table, and refuses changing a recorded clock-in, a recorded clock-out once set, a break time once set, a correction request's contents, or a decided correction.
- Roles are read from the existing protected roles table. Nothing in this change lets anyone grant themselves a role.

**What the activity marker never holds:** message contents, passwords, payment details, keystrokes, form contents, screenshots, page addresses. It is one true/false per minute. The staff notice shown before the first clock-in lists exactly this.

## Confirmation: nothing existing was changed

- The change contains only CREATE TABLE, CREATE INDEX, CREATE FUNCTION, CREATE TRIGGER (on the five new tables only), and permission statements on the new tables and functions.
- It contains no DROP, no TRUNCATE, no UPDATE or DELETE of existing rows, and no change to any existing table, column, policy, function or trigger.
- In the rehearsal, a fingerprint of every existing table, column, policy, function, grant and trigger was taken before and after: identical (check 94).
- It reads two existing things without changing them: the staff roles table (to know who is staff or Owner) and the admin action history (so you can see what work was done during a shift: action name, kind of record and time only).

## Test results

**Rehearsal on a throwaway copy of the database structure (not your live data): 96 of 96 checks passed**, re-run tonight right before applying. They cover: clock in and out; refusing a second clock-in; breaks; the notice must be accepted first; staff A cannot see or change staff B's shifts, breaks or corrections; an Admin is refused the Owner views and decisions; the Owner cannot decide their own correction; original times stay after an approved correction; a decided correction cannot be changed; overlapping corrected shifts are refused; records stay after a role is removed; removal and re-apply.

**Live database, after applying, as a brand-new ordinary member and as a signed-out visitor** (every attempt refused):

```
== signed-in ordinary member
 read staff_time_policy_acks (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shifts (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shift_breaks (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shift_activity (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_time_corrections (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 insert shift (403, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, I')
 give self owner role (403, '{"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy for table \\"u')
 call staff_clock_in (400, '{"code":"P0001","details":null,"hint":null,"message":"Staff access required"}')
 call staff_time_acknowledge (400, '{"code":"P0001","details":null,"hint":null,"message":"Staff access required"}')
 call owner_time_shifts (400, '{"code":"P0001","details":null,"hint":null,"message":"Owner access required"}')
 call owner_time_corrections (400, '{"code":"P0001","details":null,"hint":null,"message":"Owner access required"}')
 call owner_time_decide (400, '{"code":"P0001","details":null,"hint":null,"message":"Owner access required"}')
 call owner_time_shift_detail (400, '{"code":"P0001","details":null,"hint":null,"message":"Owner access required"}')
 call staff_time_my_shifts (400, '{"code":"P0001","details":null,"hint":null,"message":"Staff access required"}')
 call staff_time_role (403, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_time_role"}')
 call staff_time_status (200, '{"is_staff": false}')
 call staff_activity_ping (200, 'false')
== visitor not signed in
 read staff_time_policy_acks (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shifts (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shift_breaks (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_shift_activity (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 read staff_time_corrections (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON')
 insert shift (401, '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, I')
 give self owner role (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function has_role"}')
 call staff_clock_in (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_clock_in"}')
 call staff_time_acknowledge (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_time_acknowledge"}')
 call owner_time_shifts (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function owner_time_shifts"}')
 call owner_time_corrections (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function owner_time_corrections"}')
 call owner_time_decide (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function owner_time_decide"}')
 call owner_time_shift_detail (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function owner_time_shift_detail"}')
 call staff_time_my_shifts (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_time_my_shifts"}')
 call staff_time_role (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_time_role"}')
 call staff_time_status (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_time_status"}')
 call staff_activity_ping (401, '{"code":"42501","details":null,"hint":null,"message":"permission denied for function staff_activity_ping"}')
```

(`staff_time_status` answering `is_staff: false` and `staff_activity_ping` answering `false` are refusals: they tell a non-staff caller nothing and record nothing.)

**Not tested on the live database:** one staff member against another, and an Admin against the Owner views. That would need giving a test account a real staff role on your live site, which I will not do without your say-so. Those cases passed in the rehearsal only.

## Known limits (unchanged from my earlier report)

- A yes/no interaction signal is not proof of work, and a staff member with technical skill could send it without really working. Clocked hours do not depend on it.
- A suspended staff member who still holds a staff role can still clock in. Removing the role stops it.
- If you (the Owner) ever need your own time corrected, there is no one who can approve it.
- There is no deletion schedule and no export yet. Records are kept indefinitely.
- Personal staff codes do not yet protect individual staff actions; that is separate from this change.

## Can it be removed safely?

Yes. A removal script exists and was rehearsed (check 95: it removes the five tables and 20 functions and leaves everything else as it was; check 96: it applies cleanly again afterwards). Because all five are empty, removing them now loses nothing. Removing is itself a live-database change that deletes tables, so I will only do it if you tell me to.

## The complete SQL that was applied

```sql
CREATE TABLE public.staff_time_policy_acks (
  user_id uuid NOT NULL, policy_version integer NOT NULL, acknowledged_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, policy_version)
);
CREATE TABLE public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  staff_role text NOT NULL,
  clock_in timestamptz NOT NULL DEFAULT now(),
  clock_out timestamptz,
  adjusted_clock_in timestamptz,
  adjusted_clock_out timestamptz,
  adjusted_by uuid,
  from_correction boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (clock_out IS NULL OR clock_out >= clock_in),
  CHECK (adjusted_clock_out IS NULL OR adjusted_clock_in IS NULL OR adjusted_clock_out > adjusted_clock_in)
);
CREATE UNIQUE INDEX staff_shifts_one_open ON public.staff_shifts (staff_id) WHERE clock_out IS NULL;
CREATE INDEX staff_shifts_staff_time ON public.staff_shifts (staff_id, clock_in DESC);
CREATE TABLE public.staff_shift_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid NOT NULL REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX staff_shift_breaks_one_open ON public.staff_shift_breaks (shift_id) WHERE ended_at IS NULL;
CREATE TABLE public.staff_shift_activity (
  shift_id uuid NOT NULL REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  minute timestamptz NOT NULL,
  interacted boolean NOT NULL,
  PRIMARY KEY (shift_id, minute)
);
CREATE TABLE public.staff_time_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid REFERENCES public.staff_shifts(id),
  staff_id uuid NOT NULL,
  original_clock_in timestamptz, original_clock_out timestamptz,
  requested_clock_in timestamptz NOT NULL, requested_clock_out timestamptz NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requested_clock_out > requested_clock_in)
);
CREATE UNIQUE INDEX staff_time_corrections_one_pending ON public.staff_time_corrections (shift_id) WHERE status = 'pending' AND shift_id IS NOT NULL;

REVOKE ALL ON public.staff_time_policy_acks, public.staff_shifts, public.staff_shift_breaks, public.staff_shift_activity, public.staff_time_corrections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_time_policy_acks, public.staff_shifts, public.staff_shift_breaks, public.staff_shift_activity, public.staff_time_corrections TO service_role;
ALTER TABLE public.staff_time_policy_acks ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_policy_acks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shifts ENABLE ROW LEVEL SECURITY;            ALTER TABLE public.staff_shifts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_breaks ENABLE ROW LEVEL SECURITY;      ALTER TABLE public.staff_shift_breaks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_activity ENABLE ROW LEVEL SECURITY;    ALTER TABLE public.staff_shift_activity FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_time_corrections ENABLE ROW LEVEL SECURITY;  ALTER TABLE public.staff_time_corrections FORCE ROW LEVEL SECURITY;

CREATE FUNCTION public.staff_time_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'Timesheet records cannot be removed'; END IF;
  IF TG_TABLE_NAME = 'staff_shifts' THEN
    IF NEW.clock_in IS DISTINCT FROM OLD.clock_in OR NEW.staff_id IS DISTINCT FROM OLD.staff_id OR (OLD.clock_out IS NOT NULL AND NEW.clock_out IS DISTINCT FROM OLD.clock_out) THEN RAISE EXCEPTION 'Recorded clock times cannot be changed'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_shift_breaks' THEN
    IF NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN RAISE EXCEPTION 'Recorded break times cannot be changed'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_time_corrections' THEN
    IF OLD.status <> 'pending' OR NEW.requested_clock_in IS DISTINCT FROM OLD.requested_clock_in OR NEW.requested_clock_out IS DISTINCT FROM OLD.requested_clock_out OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
       OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.original_clock_in IS DISTINCT FROM OLD.original_clock_in OR NEW.original_clock_out IS DISTINCT FROM OLD.original_clock_out THEN RAISE EXCEPTION 'A correction request cannot be rewritten'; END IF;
  ELSIF TG_TABLE_NAME = 'staff_shift_activity' THEN
    IF NEW.minute IS DISTINCT FROM OLD.minute OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR (OLD.interacted AND NOT NEW.interacted) THEN RAISE EXCEPTION 'Recorded activity cannot be changed'; END IF;
  ELSE
    RAISE EXCEPTION 'An acknowledgment cannot be changed';
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['staff_time_policy_acks','staff_shifts','staff_shift_breaks','staff_shift_activity','staff_time_corrections'] LOOP
    EXECUTE format('CREATE TRIGGER staff_time_guard_row BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.staff_time_guard()', t);
    EXECUTE format('CREATE TRIGGER staff_time_guard_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.staff_time_guard()', t);
  END LOOP; END $$;

CREATE FUNCTION public.staff_time_policy_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 1 $$;
CREATE FUNCTION public.staff_time_role(_uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = _uid AND role::text IN ('owner','admin','moderator','support')
  ORDER BY array_position(ARRAY['owner','admin','moderator','support'], role::text) LIMIT 1 $$;
CREATE FUNCTION public.staff_time_me() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF public.staff_time_role(uid) IS NULL THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN uid;
END $$;
CREATE FUNCTION public.staff_time_owner() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'Owner access required'; END IF;
  RETURN uid;
END $$;
CREATE FUNCTION public.staff_time_shift_json(s public.staff_shifts) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'staff_id', s.staff_id, 'staff_role', s.staff_role,
    'clock_in', coalesce(s.adjusted_clock_in, s.clock_in), 'clock_out', CASE WHEN s.clock_out IS NULL THEN NULL ELSE coalesce(s.adjusted_clock_out, s.clock_out) END,
    'recorded_clock_in', s.clock_in, 'recorded_clock_out', s.clock_out, 'corrected', s.adjusted_by IS NOT NULL, 'from_correction', s.from_correction,
    'breaks', coalesce((SELECT jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) ORDER BY b.started_at) FROM public.staff_shift_breaks b WHERE b.shift_id = s.id), '[]'::jsonb),
    'interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND a.interacted),
    'no_interaction_minutes', (SELECT count(*) FROM public.staff_shift_activity a WHERE a.shift_id = s.id AND NOT a.interacted),
    'pending_correction', EXISTS (SELECT 1 FROM public.staff_time_corrections c WHERE c.shift_id = s.id AND c.status = 'pending')) $$;

CREATE FUNCTION public.staff_time_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; s public.staff_shifts; b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  r := public.staff_time_role(uid);
  IF r IS NULL THEN RETURN jsonb_build_object('is_staff', false); END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  SELECT * INTO b FROM public.staff_shift_breaks WHERE shift_id = s.id AND ended_at IS NULL;
  RETURN jsonb_build_object('is_staff', true, 'role', r, 'is_owner', r = 'owner', 'policy_version', public.staff_time_policy_version(),
    'acknowledged', EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()),
    'shift', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'break_started_at', b.started_at) END, 'now', now());
END $$;

CREATE FUNCTION public.staff_time_acknowledge(_version integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  IF _version IS DISTINCT FROM public.staff_time_policy_version() THEN RAISE EXCEPTION 'Read the current monitoring notice first'; END IF;
  INSERT INTO public.staff_time_policy_acks(user_id, policy_version) VALUES (uid, _version) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.staff_clock_in() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); s public.staff_shifts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || uid::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.staff_time_policy_acks a WHERE a.user_id = uid AND a.policy_version = public.staff_time_policy_version()) THEN RAISE EXCEPTION 'Acknowledge the monitoring notice before clocking in'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL) THEN RAISE EXCEPTION 'You are already clocked in'; END IF;
  INSERT INTO public.staff_shifts(staff_id, staff_role) VALUES (uid, public.staff_time_role(uid)) RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You are already clocked in';
END $$;

CREATE FUNCTION public.staff_clock_out() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.staff_shifts;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO s FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not clocked in'; END IF;
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE shift_id = s.id AND ended_at IS NULL;
  UPDATE public.staff_shifts SET clock_out = now() WHERE id = s.id RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'clock_in', s.clock_in, 'clock_out', s.clock_out);
END $$;

CREATE FUNCTION public.staff_break_start() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); sid uuid; b public.staff_shift_breaks;
BEGIN
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL FOR UPDATE;
  IF sid IS NULL THEN RAISE EXCEPTION 'Clock in before starting a break'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RAISE EXCEPTION 'You are already on a break'; END IF;
  INSERT INTO public.staff_shift_breaks(shift_id, staff_id) VALUES (sid, uid) RETURNING * INTO b;
  RETURN jsonb_build_object('started_at', b.started_at);
END $$;

CREATE FUNCTION public.staff_break_end() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); b public.staff_shift_breaks;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  UPDATE public.staff_shift_breaks SET ended_at = now() WHERE staff_id = uid AND ended_at IS NULL RETURNING * INTO b;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not on a break'; END IF;
  RETURN jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at);
END $$;

CREATE FUNCTION public.staff_activity_ping(_interacted boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); sid uuid;
BEGIN
  IF uid IS NULL OR public.staff_time_role(uid) IS NULL THEN RETURN false; END IF;
  SELECT id INTO sid FROM public.staff_shifts WHERE staff_id = uid AND clock_out IS NULL;
  IF sid IS NULL OR EXISTS (SELECT 1 FROM public.staff_shift_breaks WHERE shift_id = sid AND ended_at IS NULL) THEN RETURN false; END IF;
  INSERT INTO public.staff_shift_activity(shift_id, staff_id, minute, interacted) VALUES (sid, uid, date_trunc('minute', now()), coalesce(_interacted, false))
  ON CONFLICT (shift_id, minute) DO UPDATE SET interacted = public.staff_shift_activity.interacted OR EXCLUDED.interacted;
  RETURN true;
END $$;

CREATE FUNCTION public.staff_time_my_shifts(_from timestamptz, _to timestamptz) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  RETURN QUERY SELECT public.staff_time_shift_json(s) FROM public.staff_shifts s
    WHERE s.staff_id = uid AND coalesce(s.adjusted_clock_in, s.clock_in) < _to AND coalesce(s.adjusted_clock_out, s.clock_out, now()) >= _from
    ORDER BY coalesce(s.adjusted_clock_in, s.clock_in) LIMIT 400;
END $$;

CREATE FUNCTION public.staff_time_my_corrections() RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me();
BEGIN
  RETURN QUERY SELECT to_jsonb(c) - 'decided_by' FROM public.staff_time_corrections c WHERE c.staff_id = uid ORDER BY c.created_at DESC LIMIT 100;
END $$;

CREATE FUNCTION public.staff_time_request_correction(_shift uuid, _clock_in timestamptz, _clock_out timestamptz, _reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_me(); s public.staff_shifts; cid uuid;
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
  RETURN cid;
END $$;

CREATE FUNCTION public.owner_time_shifts(_from timestamptz, _to timestamptz) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT public.staff_time_shift_json(s) FROM public.staff_shifts s
    WHERE coalesce(s.adjusted_clock_in, s.clock_in) < _to AND coalesce(s.adjusted_clock_out, s.clock_out, now()) >= _from
    ORDER BY coalesce(s.adjusted_clock_in, s.clock_in) LIMIT 2000;
END $$;

CREATE FUNCTION public.owner_time_corrections(_status text DEFAULT 'pending') RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.staff_time_owner();
  RETURN QUERY SELECT to_jsonb(c) FROM public.staff_time_corrections c WHERE _status IS NULL OR c.status = _status ORDER BY c.created_at DESC LIMIT 300;
END $$;

CREATE FUNCTION public.owner_time_decide(_correction uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := public.staff_time_owner(); c public.staff_time_corrections; sid uuid;
BEGIN
  SELECT * INTO c FROM public.staff_time_corrections WHERE id = _correction FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Correction not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_time:' || c.staff_id::text, 0));
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'This correction was already decided'; END IF;
  IF c.staff_id = uid THEN RAISE EXCEPTION 'You cannot decide your own correction'; END IF;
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
  UPDATE public.staff_time_corrections SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = uid, decided_at = now(), decision_note = nullif(btrim(coalesce(_note, '')), ''),
    shift_id = coalesce(shift_id, sid) WHERE id = c.id;
  PERFORM public.notify_user(_user_id => c.staff_id, _type => 'timesheet', _category => 'account',
    _body => CASE WHEN _approve THEN 'Your timesheet correction was approved.' ELSE 'Your timesheet correction was not approved. Open your timesheet to see why.' END, _link => '/admin/timesheet');
  RETURN jsonb_build_object('ok', true, 'shift_id', sid);
END $$;

CREATE FUNCTION public.owner_time_shift_detail(_shift uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.staff_shifts;
BEGIN
  PERFORM public.staff_time_owner();
  SELECT * INTO s FROM public.staff_shifts WHERE id = _shift;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift not found'; END IF;
  RETURN jsonb_build_object('shift', public.staff_time_shift_json(s),
    'minutes', coalesce((SELECT jsonb_agg(jsonb_build_object('minute', a.minute, 'interacted', a.interacted) ORDER BY a.minute) FROM public.staff_shift_activity a WHERE a.shift_id = s.id), '[]'::jsonb),
    'work', coalesce((SELECT jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'record', l.target_table) ORDER BY l.created_at)
      FROM (SELECT created_at, action, target_table FROM public.admin_action_log WHERE admin_id = s.staff_id AND created_at >= s.clock_in AND created_at <= coalesce(s.clock_out, now()) ORDER BY created_at LIMIT 500) l), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.staff_time_guard(), public.staff_time_policy_version(), public.staff_time_role(uuid), public.staff_time_me(), public.staff_time_owner(), public.staff_time_shift_json(public.staff_shifts),
  public.staff_time_status(), public.staff_time_acknowledge(integer), public.staff_clock_in(), public.staff_clock_out(), public.staff_break_start(), public.staff_break_end(), public.staff_activity_ping(boolean),
  public.staff_time_my_shifts(timestamptz, timestamptz), public.staff_time_my_corrections(), public.staff_time_request_correction(uuid, timestamptz, timestamptz, text),
  public.owner_time_shifts(timestamptz, timestamptz), public.owner_time_corrections(text), public.owner_time_decide(uuid, boolean, text), public.owner_time_shift_detail(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_time_status(), public.staff_time_acknowledge(integer), public.staff_clock_in(), public.staff_clock_out(), public.staff_break_start(), public.staff_break_end(), public.staff_activity_ping(boolean),
  public.staff_time_my_shifts(timestamptz, timestamptz), public.staff_time_my_corrections(), public.staff_time_request_correction(uuid, timestamptz, timestamptz, text),
  public.owner_time_shifts(timestamptz, timestamptz), public.owner_time_corrections(text), public.owner_time_decide(uuid, boolean, text), public.owner_time_shift_detail(uuid) TO authenticated, service_role;
```
