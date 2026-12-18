-- Switch-off for member activity status. Restores the two replaced steps exactly as they ran before, removes the
-- triggers and the channel rule, closes the new entry points. Keeps both record tables and every row.
DROP TRIGGER IF EXISTS zz_member_live_now_ring ON public.live_streams;
DROP TRIGGER IF EXISTS zz_member_activity_block ON public.user_blocks;
DROP TRIGGER IF EXISTS zz_member_activity_unfollow ON public.follows;
DROP TRIGGER IF EXISTS zz_member_activity_profile ON public.personal_social_identities;
DROP TRIGGER IF EXISTS zz_member_activity_deactivated ON public.account_deactivations;
DROP POLICY IF EXISTS "Members hear only activity they may see" ON realtime.messages;
REVOKE ALL ON FUNCTION public.activity_sign_out(), public.member_activity(uuid[]), public.my_activity_visibility(),
  public.set_activity_visibility(text), public.member_activity_topic_allowed(text), public.member_live_now(uuid[]) FROM PUBLIC, anon, authenticated;
-- The two steps exactly as they run on the live database today (checked against live-hashes.txt by run.sh).
CREATE OR REPLACE FUNCTION public.touch_presence() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  INSERT INTO public.user_messaging_prefs (user_id, last_active_at) VALUES (_uid, now())
  ON CONFLICT (user_id) DO UPDATE SET last_active_at = now()
   WHERE public.user_messaging_prefs.last_active_at IS NULL OR public.user_messaging_prefs.last_active_at < now() - interval '45 seconds';
END $function$;
CREATE OR REPLACE FUNCTION public.dm_presence(_ids uuid[]) RETURNS TABLE (user_id uuid, online boolean, last_active_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT p.user_id, p.last_active_at > now() - interval '5 minutes', p.last_active_at
  FROM public.user_messaging_prefs p
  WHERE auth.uid() IS NOT NULL
    AND p.user_id = ANY (_ids[1:100]) AND p.show_presence AND p.last_active_at IS NOT NULL
    AND COALESCE((SELECT me.show_presence FROM public.user_messaging_prefs me WHERE me.user_id = auth.uid()), true)
    AND NOT public.comm_users_blocked(p.user_id, auth.uid())
    AND EXISTS (SELECT 1 FROM public.message_requests r WHERE r.status = 'accepted'
      AND ((r.sender_id = auth.uid() AND r.recipient_id = p.user_id) OR (r.sender_id = p.user_id AND r.recipient_id = auth.uid())));
$function$;
