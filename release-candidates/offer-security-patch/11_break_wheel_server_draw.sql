-- REVIEW ONLY: independent emergency part 11. Never automatically applied.
-- Host-side random selection and ordinary show edits currently decide the Break Wheel.
-- New entry points choose from verified paid ownership, keep a permanent snapshot and
-- reveal that same result once. No payment, reward, ownership or inventory writes occur.
CREATE TABLE IF NOT EXISTS public.break_wheel_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id uuid NOT NULL,
  host_id uuid NOT NULL,
  request_id uuid NOT NULL,
  slots jsonb NOT NULL,
  slot_number integer NOT NULL,
  slot_label text NOT NULL,
  winner_id uuid,
  winner_username text NOT NULL,
  order_id uuid,
  preview boolean NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  settled_at timestamptz,
  outcome text CHECK (outcome IN ('revealed','unavailable')),
  dismissed_at timestamptz,
  UNIQUE(stream_id, request_id)
);
REVOKE ALL ON public.break_wheel_draws FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.break_wheel_draws TO authenticated;
GRANT ALL ON public.break_wheel_draws TO service_role;
ALTER TABLE public.break_wheel_draws ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Break host reads draw history" ON public.break_wheel_draws FOR SELECT TO authenticated
  USING (host_id = auth.uid());
CREATE UNIQUE INDEX break_wheel_one_display ON public.break_wheel_draws(stream_id) WHERE dismissed_at IS NULL;

CREATE OR REPLACE FUNCTION public.break_wheel_draws_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'Break draw records are permanent'; END IF;
  IF current_user IN ('anon','authenticated') THEN RAISE EXCEPTION 'Break draws require protected steps'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - ARRAY['settled_at','outcome','dismissed_at']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['settled_at','outcome','dismissed_at']) THEN
      RAISE EXCEPTION 'Break draw snapshots are immutable';
    END IF;
    IF (OLD.settled_at IS NOT NULL AND (NEW.settled_at IS DISTINCT FROM OLD.settled_at OR NEW.outcome IS DISTINCT FROM OLD.outcome))
      OR (OLD.dismissed_at IS NOT NULL AND NEW.dismissed_at IS DISTINCT FROM OLD.dismissed_at) THEN
      RAISE EXCEPTION 'Completed break draw stamps are immutable';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.break_wheel_draws_immutable() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER break_wheel_draws_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.break_wheel_draws
  FOR EACH ROW EXECUTE FUNCTION public.break_wheel_draws_immutable();
CREATE TRIGGER break_wheel_draws_no_truncate BEFORE TRUNCATE ON public.break_wheel_draws
  FOR EACH STATEMENT EXECUTE FUNCTION public.break_wheel_draws_immutable();

CREATE OR REPLACE FUNCTION public.spin_break_wheel(_stream_id uuid, _request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.live_streams%ROWTYPE; _d public.break_wheel_draws%ROWTYPE; _slots jsonb;
        _pick jsonb; _preview boolean := false; _now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Active host required' USING ERRCODE='42501'; END IF;
  IF _request_id IS NULL THEN RAISE EXCEPTION 'A request identifier is required'; END IF;
  SELECT * INTO _s FROM public.live_streams WHERE id=_stream_id FOR UPDATE;
  IF _s.id IS NULL OR _s.seller_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the host can spin' USING ERRCODE='42501'; END IF;
  -- Retry is tied to this host and show; even after closing a display it never draws twice.
  SELECT * INTO _d FROM public.break_wheel_draws WHERE stream_id=_stream_id AND request_id=_request_id;
  IF _d.id IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'already_drawn',true,'draw_id',_d.id,'started_at',_d.started_at,'ends_at',_d.ends_at,'slot_number',_d.slot_number,'slots',_d.slots); END IF;
  IF _s.status <> 'live' OR coalesce(_s.mode,'') IN ('flex','show_off') OR coalesce(_s.stream_type,'') IN ('flex','show_off') THEN
    RAISE EXCEPTION 'Break reveals require a live sale show';
  END IF;
  IF EXISTS(SELECT 1 FROM public.break_wheel_draws WHERE stream_id=_stream_id AND dismissed_at IS NULL) THEN
    RETURN jsonb_build_object('ok',false,'reason','display_pending');
  END IF;
  -- Same stream-first lock order as claim_break_slots, then order ids in a stable order.
  PERFORM 1 FROM public.orders o WHERE o.id IN (SELECT b.order_id FROM public.break_slots b WHERE b.stream_id=_stream_id) ORDER BY o.id FOR UPDATE;
  SELECT jsonb_agg(jsonb_build_object('slot_number', b.slot_number, 'label',coalesce(b.character_label,_s.break_slot_prefix || b.slot_number::text),
    'buyer_id',b.buyer_id,'username',coalesce(p.username,'member'),'order_id',b.order_id) ORDER BY b.slot_number)
    INTO _slots FROM public.get_paid_break_slots(_stream_id) b JOIN public.profiles p ON p.id=b.buyer_id
    WHERE b.slot_number IS NOT NULL AND b.released_at IS NULL;
  IF _slots IS NULL THEN
    IF EXISTS(SELECT 1 FROM public.break_slots WHERE stream_id=_stream_id) THEN RAISE EXCEPTION 'No paid break slots are ready'; END IF;
    _preview := true;
    IF coalesce(jsonb_array_length(_s.break_characters),0) < 2 AND coalesce(_s.break_slot_count,0) < 2 THEN RAISE EXCEPTION 'Set up at least 2 characters'; END IF;
    SELECT jsonb_agg(jsonb_build_object('slot_number',n,'label',coalesce(_s.break_characters->>(n-1),coalesce(_s.break_slot_prefix,'#') || n::text),'username','—'))
      INTO _slots FROM generate_series(1,CASE WHEN jsonb_array_length(_s.break_characters)>0 THEN jsonb_array_length(_s.break_characters) ELSE _s.break_slot_count END) n;
  END IF;
  SELECT s INTO _pick FROM jsonb_array_elements(_slots) s ORDER BY gen_random_uuid() LIMIT 1;
  INSERT INTO public.break_wheel_draws(stream_id,host_id,request_id,slots,slot_number,slot_label,winner_id,winner_username,order_id,preview,started_at,ends_at)
    VALUES (_stream_id,_s.seller_id,_request_id,_slots,(_pick->>'slot_number')::int,_pick->>'label',(_pick->>'buyer_id')::uuid,_pick->>'username',(_pick->>'order_id')::uuid,_preview,_now,_now+interval '6.5 seconds') RETURNING * INTO _d;
  UPDATE public.live_streams SET break_wheel_spinning=true,break_wheel_started_at=_d.started_at,break_wheel_ends_at=_d.ends_at,
    break_wheel_target_slot=_d.slot_number,break_wheel_last_winner_username=NULL,break_wheel_last_winner_label=NULL WHERE id=_stream_id;
  INSERT INTO public.chat_messages(stream_id,user_id,username,content,is_system,audience) VALUES (_stream_id,auth.uid(),'AI','🎡 BREAK REVEAL spinning…',true,'public');
  RETURN jsonb_build_object('ok',true,'draw_id',_d.id,'slot_number',_d.slot_number,'started_at',_d.started_at,'ends_at',_d.ends_at,'slots',_d.slots);
END $$;
REVOKE ALL ON FUNCTION public.spin_break_wheel(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spin_break_wheel(uuid,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.settle_break_wheel(_stream_id uuid, _draw_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.live_streams%ROWTYPE; _d public.break_wheel_draws%ROWTYPE; _valid boolean;
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Active host required' USING ERRCODE='42501'; END IF;
  SELECT * INTO _s FROM public.live_streams WHERE id=_stream_id FOR UPDATE;
  IF _s.seller_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the host can settle' USING ERRCODE='42501'; END IF;
  SELECT * INTO _d FROM public.break_wheel_draws WHERE id=_draw_id AND stream_id=_stream_id AND host_id=auth.uid() FOR UPDATE;
  IF _d.id IS NULL THEN RAISE EXCEPTION 'Draw not found'; END IF;
  IF _d.settled_at IS NULL THEN
    IF _d.ends_at > clock_timestamp() THEN RETURN jsonb_build_object('ok',false,'reason','still_spinning'); END IF;
    -- Recheck payment before announcing; a refunded or revoked slot never becomes a win.
    PERFORM 1 FROM public.orders WHERE id=_d.order_id FOR UPDATE;
    _valid := _d.preview OR EXISTS(SELECT 1 FROM public.get_paid_break_slots(_stream_id) b WHERE b.order_id=_d.order_id AND b.buyer_id=_d.winner_id AND b.slot_number=_d.slot_number AND b.released_at IS NULL);
    UPDATE public.break_wheel_draws SET settled_at=clock_timestamp(),outcome=CASE WHEN _valid THEN 'revealed' ELSE 'unavailable' END WHERE id=_d.id RETURNING * INTO _d;
    UPDATE public.live_streams SET break_wheel_spinning=false,
      break_wheel_last_winner_username=CASE WHEN _valid THEN _d.winner_username ELSE NULL END,
      break_wheel_last_winner_label=CASE WHEN _valid THEN _d.slot_label ELSE NULL END WHERE id=_stream_id;
    IF _valid THEN
      INSERT INTO public.chat_messages(id,stream_id,user_id,username,content,is_system,audience)
        VALUES (_d.id,_stream_id,auth.uid(),'AI',CASE WHEN _d.preview THEN '🎡 Test spin landed on ' || _d.slot_label || ' (no claims yet)'
          ELSE '🏆 BREAK WIN — ' || _d.slot_label || ' goes to @' || _d.winner_username || '!' END,true,'public') ON CONFLICT(id) DO NOTHING;
    END IF;
  END IF;
  RETURN jsonb_build_object('ok',true,'draw_id',_d.id,'outcome',_d.outcome,'preview',_d.preview,'slot_number',_d.slot_number,'label',_d.slot_label,'username',_d.winner_username);
END $$;
REVOKE ALL ON FUNCTION public.settle_break_wheel(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_break_wheel(uuid,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dismiss_break_wheel(_stream_id uuid, _draw_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.live_streams%ROWTYPE; _d public.break_wheel_draws%ROWTYPE;
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Active host required' USING ERRCODE='42501'; END IF;
  SELECT * INTO _s FROM public.live_streams WHERE id=_stream_id FOR UPDATE;
  IF _s.seller_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the host can dismiss' USING ERRCODE='42501'; END IF;
  SELECT * INTO _d FROM public.break_wheel_draws WHERE id=_draw_id AND stream_id=_stream_id AND host_id=auth.uid() FOR UPDATE;
  IF _d.id IS NULL THEN RAISE EXCEPTION 'Draw not found'; END IF;
  IF _d.settled_at IS NULL THEN RAISE EXCEPTION 'Reveal the result before dismissing'; END IF;
  IF _d.dismissed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'already_dismissed',true); END IF;
  UPDATE public.break_wheel_draws SET dismissed_at=clock_timestamp() WHERE id=_d.id;
  UPDATE public.live_streams SET break_wheel_last_winner_username=NULL,break_wheel_last_winner_label=NULL,break_wheel_target_slot=NULL WHERE id=_stream_id;
  RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.dismiss_break_wheel(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_break_wheel(uuid,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.break_wheel_browser_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.break_wheel_spinning OR NEW.break_wheel_target_slot IS NOT NULL OR NEW.break_wheel_started_at IS NOT NULL OR NEW.break_wheel_ends_at IS NOT NULL OR NEW.break_wheel_last_winner_username IS NOT NULL OR NEW.break_wheel_last_winner_label IS NOT NULL THEN RAISE EXCEPTION 'New shows cannot contain break results'; END IF;
  ELSE
    IF ROW(NEW.break_wheel_spinning,NEW.break_wheel_started_at,NEW.break_wheel_ends_at,NEW.break_wheel_target_slot,NEW.break_wheel_last_winner_username,NEW.break_wheel_last_winner_label)
      IS DISTINCT FROM ROW(OLD.break_wheel_spinning,OLD.break_wheel_started_at,OLD.break_wheel_ends_at,OLD.break_wheel_target_slot,OLD.break_wheel_last_winner_username,OLD.break_wheel_last_winner_label) THEN RAISE EXCEPTION 'Break results require protected steps'; END IF;
    IF OLD.break_wheel_spinning AND ROW(NEW.break_characters,NEW.break_slot_count,NEW.break_slot_prefix,NEW.break_slot_price,NEW.break_mode,NEW.seller_id)
      IS DISTINCT FROM ROW(OLD.break_characters,OLD.break_slot_count,OLD.break_slot_prefix,OLD.break_slot_price,OLD.break_mode,OLD.seller_id) THEN RAISE EXCEPTION 'Break configuration is locked during a reveal'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.break_wheel_browser_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER a_break_wheel_browser_guard BEFORE INSERT OR UPDATE ON public.live_streams FOR EACH ROW EXECUTE FUNCTION public.break_wheel_browser_guard();

-- Animation projection: rechecks current show audience; never returns payment/identity ids.
CREATE OR REPLACE FUNCTION public.read_break_wheel(_stream_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.break_wheel_draws%ROWTYPE; _slots jsonb;
BEGIN
  IF NOT public.security_review_stream_can_read(_stream_id) THEN RAISE EXCEPTION 'Show audience access required' USING ERRCODE='42501'; END IF;
  SELECT * INTO _d FROM public.break_wheel_draws WHERE stream_id=_stream_id AND dismissed_at IS NULL;
  IF _d.id IS NULL THEN RETURN NULL; END IF;
  SELECT jsonb_agg(jsonb_build_object('slot_number',s->'slot_number','label',s->>'label','username',s->>'username')) INTO _slots FROM jsonb_array_elements(_d.slots) s;
  RETURN jsonb_build_object('draw_id',_d.id,'slot_number',_d.slot_number,'slots',_slots,'started_at',_d.started_at,'ends_at',_d.ends_at,'settled_at',_d.settled_at,'outcome',_d.outcome,'preview',_d.preview);
END $$;
REVOKE ALL ON FUNCTION public.read_break_wheel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_break_wheel(uuid) TO anon, authenticated, service_role;
