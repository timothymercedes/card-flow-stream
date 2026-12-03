CREATE OR REPLACE FUNCTION public.record_stream_minutes(_stream_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s record; total int; delta int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT id, seller_id, started_at, ended_at, minutes_credited INTO s
    FROM public.live_streams WHERE id = _stream_id FOR UPDATE;
  IF s.id IS NULL OR s.seller_id <> auth.uid() OR s.started_at IS NULL THEN RETURN 0; END IF;
  total := LEAST(1440, GREATEST(0, floor(extract(epoch FROM (COALESCE(s.ended_at, now()) - s.started_at)) / 60)::int));
  delta := total - COALESCE(s.minutes_credited, 0);
  IF delta <= 0 THEN RETURN 0; END IF;
  UPDATE public.live_streams SET minutes_credited = total WHERE id = _stream_id;
  PERFORM public.add_stream_minutes(s.seller_id, delta);
  RETURN delta;
END $function$

