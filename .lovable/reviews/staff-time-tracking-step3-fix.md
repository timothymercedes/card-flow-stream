# Staff Time Tracking — step 3: a fix found during live testing (for your approval)

Not applied. Your live database is exactly as you approved it in step 2.

## What went wrong

When I approved the test Admin's correction as you, on the live site, the screen answered "This could not be completed. Nothing was changed." Nothing was changed: the request is still pending and no time was altered.

The cause: when a correction is decided, the person who asked is sent a notification. That notification was labelled with a type ("timesheet") that your notifications system does not accept, and its refusal cancelled the whole decision. This affects every approval and rejection, by you or by a reviewer, and also your own correction requests once a reviewer is appointed.

My earlier rehearsals did not catch it because their invented accounts had no notification settings, so no notification was ever attempted. The rehearsal now gives them settings and the refusal rule, and reproduces the failure exactly (22 checks fail without the fix).

## The fix

- The notification now uses the accepted "system" type.
- A notification that cannot be delivered, for any reason, can no longer cancel a decision or a request. The decision is the record.

It replaces two functions from step 2 (ask for a correction; record a decision) and adds one small internal helper that cannot be called from a browser. No record set, access rule, permission or recorded time is touched.

## Rehearsal (throwaway copy, live database never contacted)

**All 184 checks passed with the fix**: the 93 step-1 checks and 85 step-2 checks rerun with notifications switched on as they are live, plus new ones: notices are created with an accepted type; the reviewer is told about your request; a decision is still recorded when notifications are refused entirely; everything else in the database is unchanged; rollback returns exactly to step 2.

## Risk

Low. If a notice fails, the person is not alerted but sees the decision on their timesheet. Undo: `release-candidates/staff-timesheets-v3/rollback.sql`.

## The complete SQL

```sql
-- Staff timesheets, step 3 (NOT applied; waits for the Owner's approval): a fix. Deciding a correction failed on the
-- live site because the notice it sends used a notification type ("timesheet") that the notifications table refuses,
-- and that refusal undid the whole decision. The notice now uses the accepted "system" type, and a notice that cannot
-- be delivered can no longer undo a recorded decision. Replaces two functions from step 2 and adds one helper.
-- Changes no table, no access rule, no recorded time and no other function.

CREATE FUNCTION public.staff_time_notify(_user uuid, _body text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.notify_user(_user_id => _user, _type => 'system', _category => 'system', _body => _body, _link => '/admin/timesheet');
EXCEPTION WHEN OTHERS THEN
  NULL; -- the decision is the record; a notice that cannot be delivered must never undo it
END $$;
REVOKE ALL ON FUNCTION public.staff_time_notify(uuid, text) FROM PUBLIC, anon, authenticated;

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
      PERFORM public.staff_time_notify(v, 'The Owner asked for a timesheet correction that needs your independent review.');
    END LOOP;
  END IF;
  RETURN cid;
END $$;

CREATE OR REPLACE FUNCTION public.staff_time_apply_decision(_correction uuid, _approve boolean, _note text, _decider uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  PERFORM public.staff_time_notify(c.staff_id, CASE WHEN _approve THEN 'Your timesheet correction was approved.' ELSE 'Your timesheet correction was not approved. Open your timesheet to see why.' END);
  RETURN jsonb_build_object('ok', true, 'shift_id', sid);
END $$;
```
