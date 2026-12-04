CREATE OR REPLACE FUNCTION public.sweep_inactive_streams()
 RETURNS TABLE(ended_stream_id uuid, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  -- Auto-end streams past their auto-end window
  FOR r IN
    SELECT ls.id, ls.creator_tier, ls.last_activity_at, ls.last_host_confirmed_at,
           COALESCE(cst.inactive_auto_end_minutes, 40) AS auto_end_min,
           COALESCE(cst.inactive_warning_minutes, 30)  AS warn_min
      FROM public.live_streams ls
      LEFT JOIN public.creator_stream_tiers cst
             ON cst.tier = COALESCE(ls.creator_tier, 'standard')
     WHERE ls.status = 'live'
       AND ls.last_activity_at IS NOT NULL
  LOOP
    -- already-confirmed window? skip
    IF r.last_host_confirmed_at IS NOT NULL
       AND r.last_host_confirmed_at > now() - make_interval(mins => r.warn_min)
    THEN
      CONTINUE;
    END IF;

    IF r.last_activity_at < now() - make_interval(mins => r.auto_end_min) THEN
      UPDATE public.live_streams
         SET status = 'ended',
             ended_at = now(),
             is_active = false,
             auto_end_reason = 'inactivity_auto_end'
       WHERE id = r.id AND status = 'live';
      ended_stream_id := r.id;
      reason := 'inactivity_auto_end';
      RETURN NEXT;
    ELSIF r.last_activity_at < now() - make_interval(mins => r.warn_min) THEN
      UPDATE public.live_streams
         SET inactivity_warning_at = COALESCE(inactivity_warning_at, now()),
             inactivity_auto_end_after = now() + make_interval(mins => r.auto_end_min - r.warn_min)
       WHERE id = r.id AND status = 'live';
    END IF;
  END LOOP;
END;
$function$

