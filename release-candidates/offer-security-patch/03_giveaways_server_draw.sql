-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 3 of 5: Live giveaway winners. Independent of the other parts. Adds no table
-- and no column; it adds one function the host's Draw button calls, and two guards.
--
-- What is open on the live site today (read-only check, Dec 8 2026):
--  (a) The winner is picked inside the HOST'S browser and written with an ordinary update. "Host updates
--      giveaway" lets that browser write any winner — someone who never entered, a second account, or a
--      replacement after the real winner was announced — and nothing records the earlier result.
--  (b) "Host creates giveaway" lets a browser create a giveaway that is already finished with a winner filled
--      in; create_giveaway_order then turns that into a free, paid prize order for the named account.
--  (c) The winner's displayed name is copied from the entry, which the entrant's browser typed.
--
-- After this:
--   drawing   — only draw_giveaway_winner() names a winner: host only, one draw per giveaway (a second call
--               returns the first result), chosen by the database at random from the people who actually
--               entered, one chance each, with the name read from the account, not from the entry.
--   browsers  — a host can still open a giveaway, show the drawing animation, and end one without a winner.
--               A browser can never write, change or clear the winner, reopen a finished giveaway, or move
--               it to another show or host.
--   record    — every time a winner is first set or later changed, by anyone including PullBid Live staff and
--               the trusted server role, the earlier and new winner are written to the existing audit_log,
--               which browsers cannot edit or delete. A disqualification or redraw is therefore possible only
--               through an authorised server-side step and always leaves the original result on record.
CREATE OR REPLACE FUNCTION public.draw_giveaway_winner(_giveaway_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _g public.giveaways%ROWTYPE; _me uuid := auth.uid(); _winner uuid; _name text; _n int;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to draw a giveaway' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _g FROM public.giveaways WHERE id = _giveaway_id FOR UPDATE;
  IF _g.id IS NULL THEN RAISE EXCEPTION 'Giveaway not found'; END IF;
  IF _g.seller_id <> _me THEN RAISE EXCEPTION 'Only the host can draw this giveaway' USING ERRCODE = '42501'; END IF;
  IF _g.winner_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already_drawn', true, 'winner_id', _g.winner_id, 'winner_username', _g.winner_username);
  END IF;
  IF _g.status = 'complete' THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  SELECT count(DISTINCT e.user_id) INTO _n FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id AND e.user_id <> _g.seller_id;
  SELECT x.user_id INTO _winner
    FROM (SELECT DISTINCT e.user_id FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id AND e.user_id <> _g.seller_id) x
   ORDER BY gen_random_uuid() LIMIT 1;
  IF _winner IS NULL THEN
    UPDATE public.giveaways SET status = 'complete', closed_at = coalesce(closed_at, now()) WHERE id = _g.id;
    RETURN jsonb_build_object('ok', true, 'winner_id', NULL, 'entrants', 0);
  END IF;
  SELECT coalesce(p.username, (SELECT e.username FROM public.giveaway_entries e WHERE e.giveaway_id = _g.id AND e.user_id = _winner LIMIT 1))
    INTO _name FROM (SELECT 1) one LEFT JOIN public.profiles p ON p.id = _winner;
  UPDATE public.giveaways SET status = 'complete', winner_id = _winner, winner_username = _name,
         drawn_at = now(), closed_at = coalesce(closed_at, now()) WHERE id = _g.id;
  RETURN jsonb_build_object('ok', true, 'winner_id', _winner, 'winner_username', _name, 'entrants', _n);
END $$;
REVOKE ALL ON FUNCTION public.draw_giveaway_winner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draw_giveaway_winner(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.giveaways_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'open' OR NEW.winner_id IS NOT NULL OR NEW.winner_username IS NOT NULL
       OR NEW.drawn_at IS NOT NULL OR NEW.closed_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new giveaway starts open, with no winner' USING ERRCODE = '42501';
    END IF;
    NEW.opened_at := now(); NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.winner_id IS DISTINCT FROM OLD.winner_id OR NEW.winner_username IS DISTINCT FROM OLD.winner_username
     OR NEW.drawn_at IS DISTINCT FROM OLD.drawn_at THEN
    RAISE EXCEPTION 'The winner is drawn by PullBid Live and cannot be written or changed here' USING ERRCODE = '42501';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id OR NEW.stream_id IS DISTINCT FROM OLD.stream_id THEN
    RAISE EXCEPTION 'A giveaway cannot be moved to another host or show' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'complete' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'A finished giveaway cannot be changed or reopened' USING ERRCODE = '42501';
  END IF;
  IF NOT (NEW.status = OLD.status OR (OLD.status = 'open' AND NEW.status IN ('drawing', 'complete'))
          OR (OLD.status = 'drawing' AND NEW.status = 'complete')) THEN
    RAISE EXCEPTION 'A giveaway can only move forward: open, drawing, finished' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.giveaways_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_giveaways_browser_guard ON public.giveaways;
CREATE TRIGGER a_giveaways_browser_guard BEFORE INSERT OR UPDATE ON public.giveaways FOR EACH ROW EXECUTE FUNCTION public.giveaways_browser_guard();

-- Permanent record of every winner, for every writer. Runs as the database owner so it is written even when
-- the person making the change could not write to the audit log themselves.
CREATE OR REPLACE FUNCTION public.giveaways_winner_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.winner_id IS DISTINCT FROM OLD.winner_id THEN
    INSERT INTO public.audit_log(event_type, actor_id, actor_username, target_id, stream_id, metadata)
    VALUES (CASE WHEN OLD.winner_id IS NULL THEN 'giveaway_winner_drawn' ELSE 'giveaway_winner_changed' END,
            auth.uid(), NULL, NEW.winner_id, NEW.stream_id,
            jsonb_build_object('giveaway_id', NEW.id, 'prize', NEW.prize_label, 'host_id', NEW.seller_id,
              'previous_winner_id', OLD.winner_id, 'previous_winner_username', OLD.winner_username,
              'winner_id', NEW.winner_id, 'winner_username', NEW.winner_username,
              'entrants', (SELECT count(DISTINCT e.user_id) FROM public.giveaway_entries e WHERE e.giveaway_id = NEW.id),
              'written_by', session_user));
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.giveaways_winner_audit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS z_giveaways_winner_audit ON public.giveaways;
CREATE TRIGGER z_giveaways_winner_audit AFTER UPDATE ON public.giveaways FOR EACH ROW EXECUTE FUNCTION public.giveaways_winner_audit();
