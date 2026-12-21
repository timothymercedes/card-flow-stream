-- Approval candidate: no production application without separate Owner approval.
-- Canonical identities, current public live rooms, or an ordinary public-profile handoff.
CREATE OR REPLACE FUNCTION public.ko_recipient_people(_ids uuid[]) RETURNS TABLE(id uuid,username text,avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p.id,p.username,p.avatar_url FROM public.public_profiles_by_ids(_ids) p
 WHERE auth.uid() IS NOT NULL AND public.social_users_unblocked(p.id) AND NOT public.account_is_deactivated(p.id)
$$;
REVOKE ALL ON FUNCTION public.ko_recipient_people(uuid[]) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.ko_recipient_people(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.start_profile_ko(_stream uuid,_members uuid[],_message text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE source public.live_streams; member uuid; who record; live_id uuid; destinations jsonb:='[]'; host_name text;
BEGIN
 IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Sign in with an active account'; END IF;
 SELECT * INTO source FROM public.live_streams WHERE id=_stream FOR UPDATE;
 IF source.id IS NULL OR source.seller_id<>auth.uid() OR source.status<>'live' THEN RAISE EXCEPTION 'Only the live host can start KickOut'; END IF;
 IF _members IS NULL OR cardinality(_members)<1 OR cardinality(_members)>3 OR
 (SELECT count(DISTINCT x) FROM unnest(_members) x)<>cardinality(_members) THEN RAISE EXCEPTION 'Choose 1 to 3 different creators'; END IF;
 IF length(coalesce(_message,''))>120 THEN RAISE EXCEPTION 'Goodbye messages must be 120 characters or fewer'; END IF;
 IF source.ko_active THEN
   IF ARRAY(SELECT (x->>'seller_id')::uuid FROM jsonb_array_elements(source.ko_destinations) x) IS DISTINCT FROM _members THEN RAISE EXCEPTION 'KickOut is already in progress'; END IF;
   RETURN source.ko_destinations;
 END IF;
 IF source.ends_at IS NOT NULL AND source.ends_at>now() OR
 (source.current_bidder_id IS NOT NULL AND NOT(source.winner_id IS NOT DISTINCT FROM source.current_bidder_id AND source.winning_bid IS NOT DISTINCT FROM source.current_bid)) THEN RAISE EXCEPTION 'Finish the auction round before KickOut'; END IF;
 FOREACH member IN ARRAY _members LOOP
   IF member IS NULL OR member=auth.uid() THEN RAISE EXCEPTION 'Choose another creator'; END IF;
   -- This is the same caller-filtered identity projection used elsewhere, not a profile bypass.
   SELECT p.* INTO who FROM public.ko_recipient_people(ARRAY[member]) p WHERE p.id=member;
   IF who.id IS NULL OR nullif(trim(who.username),'') IS NULL THEN RAISE EXCEPTION 'That creator is unavailable'; END IF;
   SELECT id INTO live_id FROM public.live_streams WHERE seller_id=member AND status='live' AND NOT coalesce(is_private,false)
    AND public.security_review_stream_can_read(id) ORDER BY started_at DESC NULLS LAST,id LIMIT 1;
   destinations:=destinations||jsonb_build_array(jsonb_build_object('seller_id',member,'username',who.username,'avatar_url',who.avatar_url,'stream_id',live_id));
 END LOOP;
 UPDATE public.live_streams SET ko_active=true,ko_destinations=destinations,ko_message=nullif(_message,''),ko_started_at=now() WHERE id=_stream;
 SELECT username INTO host_name FROM public.profiles WHERE id=auth.uid();
 FOREACH member IN ARRAY _members LOOP
   -- Preferences determine delivery. A notification fault never blocks the handoff.
   BEGIN
     PERFORM public.notify_user(_user_id=>member,_type=>'system',_category=>'live',
      _body=>'@'||coalesce(host_name,'host')||' is sending viewers to you with K.O. If you are not live, they will visit your public profile.',_link=>'/live/'||_stream::text);
   EXCEPTION WHEN OTHERS THEN NULL; END;
 END LOOP;
 RETURN destinations;
END $$;
REVOKE ALL ON FUNCTION public.start_profile_ko(uuid,uuid[],text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.start_profile_ko(uuid,uuid[],text) TO authenticated;
