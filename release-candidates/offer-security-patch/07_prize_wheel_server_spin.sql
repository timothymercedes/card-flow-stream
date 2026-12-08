-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 7 of 10: Live prize wheel. Independent of the other parts.
--
-- What is open on the live site today (read-only check, Dec 8 2026): the wheel's result is chosen inside the
-- browser that presses SPIN and written with ordinary updates. The host's browser can write any slot as the
-- landing slot, record any member as the winner, record a win with no spin at all, record the same spin twice,
-- and change the slots or their odds while the wheel is turning. A viewer allowed to spin can start a spin
-- with a result of their choosing only because an older rule resets the fields they send — the host has no
-- such limit.
--
-- After this:
--   spinning — only spin_live_wheel() starts a spin. The database locks the wheel and its slots, copies the
--              slots and odds in force at that moment into a permanent draw record, and picks the landing slot
--              itself. The browser receives the result only to play the animation that reveals it.
--   result   — only settle_live_wheel_spin() records the win, once, from that draw record, after the spin time
--              has passed. The winner is read from the show (its current top bidder, otherwise the host), not
--              sent by a browser. A repeated or replayed request returns the result already recorded.
--   browsers — may still create the wheel, name it, set the spin time, allow viewer spins, add/remove/shuffle
--              slots while the wheel is unlocked, choose Keep/Remove for the landed slot, and Reset. They can
--              never write a result, a winner, the spinning state, or change slots during a spin or while the
--              wheel is locked.
-- Also found: since a rule change on May 11 2026 the row rule "Viewer triggers allowed spin" refers back to the
-- wheel table itself, and the database answers every wheel edit by a signed-in member — the host's included —
-- with "infinite recursion detected in policy". The last recorded spin on the live site is May 5 2026. In
-- other words the wheel cannot currently be spun, reset or re-timed at all (reproduced in the rehearsal:
-- BEFORE 15). That rule existed only so a viewer could start a spin by editing the wheel; viewers now spin
-- through spin_live_wheel(), so this part removes it, which also makes the wheel usable again. Undoing this
-- part puts the rule back exactly as it was.
-- Adds one record table, wheel_spin_draws (kept for good; undoing this part never deletes it).
-- The separate set-completion reward wheel already draws inside the database (spin_collection_wheel, one spin
-- per completed set enforced by a unique rule) and is not changed.
CREATE TABLE IF NOT EXISTS public.wheel_spin_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wheel_id uuid NOT NULL,
  stream_id uuid NOT NULL,
  host_id uuid NOT NULL,
  triggered_by uuid NOT NULL,
  slot_id uuid NOT NULL,
  slot_label text NOT NULL,
  slot_weight integer NOT NULL,
  total_weight integer NOT NULL,
  slots jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  settled_at timestamptz,
  spin_id uuid,
  winner_id uuid,
  winner_username text
);
CREATE UNIQUE INDEX IF NOT EXISTS wheel_spin_draws_one_open ON public.wheel_spin_draws(wheel_id) WHERE settled_at IS NULL;
CREATE INDEX IF NOT EXISTS wheel_spin_draws_by_stream ON public.wheel_spin_draws(stream_id, started_at);
REVOKE ALL ON public.wheel_spin_draws FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.wheel_spin_draws TO authenticated;
GRANT ALL ON public.wheel_spin_draws TO service_role;
ALTER TABLE public.wheel_spin_draws ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Host, spinner, winner and staff read wheel draws" ON public.wheel_spin_draws;
CREATE POLICY "Host, spinner, winner and staff read wheel draws" ON public.wheel_spin_draws FOR SELECT TO authenticated
  USING (host_id = auth.uid() OR triggered_by = auth.uid() OR winner_id = auth.uid()
         OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Records the result of the open draw. Internal: callable only from the two functions below.
CREATE OR REPLACE FUNCTION public.wheel_settle_open_draw(_wheel_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _w public.spin_wheels%ROWTYPE; _d public.wheel_spin_draws%ROWTYPE; _winner uuid; _name text; _by text; _spin uuid;
BEGIN
  SELECT * INTO _w FROM public.spin_wheels WHERE id = _wheel_id FOR UPDATE;
  SELECT * INTO _d FROM public.wheel_spin_draws WHERE wheel_id = _wheel_id AND settled_at IS NULL FOR UPDATE;
  IF _d.id IS NULL THEN
    SELECT * INTO _d FROM public.wheel_spin_draws WHERE wheel_id = _wheel_id ORDER BY started_at DESC LIMIT 1;
    RETURN jsonb_build_object('ok', true, 'already_settled', true, 'slot_id', _d.slot_id, 'slot_label', _d.slot_label,
                              'winner_id', _d.winner_id, 'winner_username', _d.winner_username);
  END IF;
  IF _d.ends_at > now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'still_spinning', 'ends_at', _d.ends_at); END IF;
  SELECT coalesce(ls.current_bidder_id, _w.seller_id) INTO _winner FROM public.live_streams ls WHERE ls.id = _w.stream_id;
  _winner := coalesce(_winner, _w.seller_id);
  SELECT coalesce(p.username, CASE WHEN _winner = _w.seller_id THEN 'host' ELSE 'top bidder' END) INTO _name
    FROM (SELECT 1) one LEFT JOIN public.profiles p ON p.id = _winner;
  SELECT coalesce(p.username, 'member') INTO _by FROM (SELECT 1) one LEFT JOIN public.profiles p ON p.id = _d.triggered_by;
  INSERT INTO public.wheel_spins(wheel_id, stream_id, triggered_by_id, triggered_by_username, winner_id, winner_username, slot_id, slot_label)
  VALUES (_w.id, _w.stream_id, _d.triggered_by, _by, _winner, _name, _d.slot_id, _d.slot_label) RETURNING id INTO _spin;
  UPDATE public.wheel_spin_draws SET settled_at = now(), spin_id = _spin, winner_id = _winner, winner_username = _name WHERE id = _d.id;
  UPDATE public.spin_wheels SET is_spinning = false, is_locked = true, pending_decision_slot_id = _d.slot_id,
         pending_decision_slot_label = _d.slot_label, last_winner_username = _name, last_winner_slot_label = _d.slot_label,
         last_winner_at = now() WHERE id = _w.id;
  RETURN jsonb_build_object('ok', true, 'slot_id', _d.slot_id, 'slot_label', _d.slot_label, 'winner_id', _winner, 'winner_username', _name, 'spin_id', _spin);
END $$;
REVOKE ALL ON FUNCTION public.wheel_settle_open_draw(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.spin_live_wheel(_wheel_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _w public.spin_wheels%ROWTYPE; _me uuid := auth.uid(); _slots jsonb; _total int; _n int; _r double precision;
        _s record; _pick record; _secs int; _ends timestamptz;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to spin' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _w FROM public.spin_wheels WHERE id = _wheel_id FOR UPDATE;
  IF _w.id IS NULL THEN RAISE EXCEPTION 'Wheel not found'; END IF;
  IF _w.seller_id <> _me THEN
    IF NOT (_w.viewer_can_spin AND _w.is_open) OR NOT EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = _w.stream_id AND ls.status = 'live') THEN
      RAISE EXCEPTION 'Only the host can spin right now' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.wheel_spin_draws d WHERE d.wheel_id = _w.id AND d.settled_at IS NULL) THEN
    IF EXISTS (SELECT 1 FROM public.wheel_spin_draws d WHERE d.wheel_id = _w.id AND d.settled_at IS NULL AND d.ends_at > now()) THEN
      RETURN (SELECT jsonb_build_object('ok', false, 'reason', 'already_spinning', 'target_slot_id', d.slot_id, 'ends_at', d.ends_at)
                FROM public.wheel_spin_draws d WHERE d.wheel_id = _w.id AND d.settled_at IS NULL);
    END IF;
    PERFORM public.wheel_settle_open_draw(_w.id); -- a finished spin nobody recorded is recorded first, never lost
    SELECT * INTO _w FROM public.spin_wheels WHERE id = _wheel_id;
  END IF;
  IF _w.pending_decision_slot_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'decision_pending'); END IF;
  -- The slots and odds in force now are locked and copied; nothing a browser does afterwards can alter this draw.
  PERFORM 1 FROM public.wheel_slots s WHERE s.wheel_id = _w.id FOR UPDATE;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'weight', s.weight, 'position', s.position) ORDER BY s.position, s.id), '[]'::jsonb),
         coalesce(sum(s.weight), 0)::int, count(*)::int
    INTO _slots, _total, _n FROM public.wheel_slots s WHERE s.wheel_id = _w.id AND s.is_active AND s.weight > 0;
  IF _n < 2 THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_enough_slots'); END IF;
  _r := random() * _total;
  FOR _s IN SELECT s.id, s.label, s.weight FROM public.wheel_slots s WHERE s.wheel_id = _w.id AND s.is_active AND s.weight > 0 ORDER BY s.position, s.id LOOP
    _pick := _s; _r := _r - _s.weight; EXIT WHEN _r < 0;
  END LOOP;
  _secs := CASE _w.spin_speed WHEN '5' THEN 5 WHEN '15' THEN 15 WHEN 'slow' THEN 15 WHEN 'fast' THEN 5 ELSE 10 END;
  _ends := now() + make_interval(secs => _secs);
  INSERT INTO public.wheel_spin_draws(wheel_id, stream_id, host_id, triggered_by, slot_id, slot_label, slot_weight, total_weight, slots, ends_at)
  VALUES (_w.id, _w.stream_id, _w.seller_id, _me, _pick.id, _pick.label, _pick.weight, _total, _slots, _ends);
  UPDATE public.spin_wheels SET is_spinning = true, is_locked = true, spin_started_at = now(), spin_ends_at = _ends,
         spin_target_slot_id = _pick.id, spin_seed = floor(random() * 1000000)::int WHERE id = _w.id;
  RETURN jsonb_build_object('ok', true, 'target_slot_id', _pick.id, 'started_at', now(), 'ends_at', _ends, 'duration_ms', _secs * 1000);
END $$;
REVOKE ALL ON FUNCTION public.spin_live_wheel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spin_live_wheel(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.settle_live_wheel_spin(_wheel_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _me uuid := auth.uid(); _host uuid;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT seller_id INTO _host FROM public.spin_wheels WHERE id = _wheel_id;
  IF _host IS NULL THEN RAISE EXCEPTION 'Wheel not found'; END IF;
  IF _host <> _me AND NOT EXISTS (SELECT 1 FROM public.wheel_spin_draws d WHERE d.wheel_id = _wheel_id AND d.settled_at IS NULL AND d.triggered_by = _me) THEN
    RAISE EXCEPTION 'Only the host or the member who spun can finish this spin' USING ERRCODE = '42501';
  END IF;
  RETURN public.wheel_settle_open_draw(_wheel_id);
END $$;
REVOKE ALL ON FUNCTION public.settle_live_wheel_spin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_live_wheel_spin(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Viewer triggers allowed spin" ON public.spin_wheels;
-- The older rule that reset a viewer's edits (trg_spin_wheels_restrict_viewer) belonged to that same path. It
-- would also undo the database's own spin when a viewer presses SPIN, so it is retired here; the guard below
-- is stricter for everyone. Its function is left untouched, and undoing this part re-attaches it.
DROP TRIGGER IF EXISTS trg_spin_wheels_restrict_viewer ON public.spin_wheels;

CREATE OR REPLACE FUNCTION public.spin_wheels_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_spinning OR NEW.spin_started_at IS NOT NULL OR NEW.spin_ends_at IS NOT NULL OR NEW.spin_target_slot_id IS NOT NULL
       OR NEW.spin_seed IS NOT NULL OR NEW.last_winner_username IS NOT NULL OR NEW.last_winner_slot_label IS NOT NULL
       OR NEW.last_winner_at IS NOT NULL OR NEW.pending_decision_slot_id IS NOT NULL OR NEW.pending_decision_slot_label IS NOT NULL THEN
      RAISE EXCEPTION 'A new wheel starts idle, with no result' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF OLD.is_spinning THEN RAISE EXCEPTION 'The wheel is locked while it is spinning' USING ERRCODE = '42501'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.stream_id IS DISTINCT FROM OLD.stream_id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A wheel cannot be moved to another host or show' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_spinning IS DISTINCT FROM OLD.is_spinning OR NEW.spin_started_at IS DISTINCT FROM OLD.spin_started_at
     OR NEW.spin_ends_at IS DISTINCT FROM OLD.spin_ends_at OR NEW.spin_target_slot_id IS DISTINCT FROM OLD.spin_target_slot_id
     OR NEW.spin_seed IS DISTINCT FROM OLD.spin_seed THEN
    RAISE EXCEPTION 'Spins are started and decided by PullBid Live, not written here' USING ERRCODE = '42501';
  END IF;
  -- A recorded result can be cleared from the display (Keep/Remove, Reset) but never written or altered.
  IF (NEW.last_winner_username IS DISTINCT FROM OLD.last_winner_username AND NEW.last_winner_username IS NOT NULL)
     OR (NEW.last_winner_slot_label IS DISTINCT FROM OLD.last_winner_slot_label AND NEW.last_winner_slot_label IS NOT NULL)
     OR (NEW.last_winner_at IS DISTINCT FROM OLD.last_winner_at AND NEW.last_winner_at IS NOT NULL)
     OR (NEW.pending_decision_slot_id IS DISTINCT FROM OLD.pending_decision_slot_id AND NEW.pending_decision_slot_id IS NOT NULL)
     OR (NEW.pending_decision_slot_label IS DISTINCT FROM OLD.pending_decision_slot_label AND NEW.pending_decision_slot_label IS NOT NULL) THEN
    RAISE EXCEPTION 'A wheel result is recorded by PullBid Live and cannot be written or changed here' USING ERRCODE = '42501';
  END IF;
  IF OLD.is_locked AND NOT NEW.is_locked AND NEW.pending_decision_slot_id IS NOT NULL THEN
    RAISE EXCEPTION 'Choose Keep or Remove for the last result before unlocking the wheel' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.spin_wheels_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_spin_wheels_browser_guard ON public.spin_wheels;
CREATE TRIGGER a_spin_wheels_browser_guard BEFORE INSERT OR UPDATE ON public.spin_wheels FOR EACH ROW EXECUTE FUNCTION public.spin_wheels_browser_guard();

-- Slots and odds: free while the wheel is unlocked; frozen during a spin and while it stays locked afterwards,
-- except that the host may remove the slot the wheel just landed on (the Remove choice).
CREATE OR REPLACE FUNCTION public.wheel_slots_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE _w public.spin_wheels%ROWTYPE; _wid uuid;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _wid := CASE WHEN TG_OP = 'DELETE' THEN OLD.wheel_id ELSE NEW.wheel_id END;
  IF TG_OP = 'UPDATE' AND NEW.wheel_id IS DISTINCT FROM OLD.wheel_id THEN
    RAISE EXCEPTION 'A slot cannot be moved to another wheel' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _w FROM public.spin_wheels WHERE id = _wid;
  IF _w.is_spinning THEN RAISE EXCEPTION 'The wheel is locked while it is spinning' USING ERRCODE = '42501'; END IF;
  IF _w.is_locked AND NOT (TG_OP = 'DELETE' AND OLD.id = _w.pending_decision_slot_id) THEN
    RAISE EXCEPTION 'The wheel is locked — reset it to edit its slots' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.wheel_slots_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_wheel_slots_browser_guard ON public.wheel_slots;
CREATE TRIGGER a_wheel_slots_browser_guard BEFORE INSERT OR UPDATE OR DELETE ON public.wheel_slots FOR EACH ROW EXECUTE FUNCTION public.wheel_slots_browser_guard();

-- Results: written only by the settle step above.
CREATE OR REPLACE FUNCTION public.wheel_spins_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Wheel results are recorded by PullBid Live and cannot be written, changed or removed here' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.wheel_spins_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_wheel_spins_browser_guard ON public.wheel_spins;
CREATE TRIGGER a_wheel_spins_browser_guard BEFORE INSERT OR UPDATE OR DELETE ON public.wheel_spins FOR EACH ROW EXECUTE FUNCTION public.wheel_spins_browser_guard();
