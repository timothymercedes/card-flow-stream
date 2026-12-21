-- REVIEW CANDIDATE ONLY. Do not apply without separate Owner approval.
-- Existing requests and messages stay intact. No financial or auction fields change.
ALTER TABLE public.ko_requests ALTER COLUMN from_stream_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS ko_requests_sender_recent_idx ON public.ko_requests(from_seller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ko_requests_receiver_recent_idx ON public.ko_requests(to_stream_id,status,created_at DESC);

CREATE OR REPLACE FUNCTION public.request_member_ko(_target uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor uuid := auth.uid(); target public.live_streams; source uuid; existing uuid; who text; picture text; result uuid;
BEGIN
 IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Sign in with an active account to request KickOut'; END IF;
 -- Serializes all requests from this account, including requests to different shows.
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,71));
 SELECT * INTO target FROM public.live_streams WHERE id=_target FOR SHARE;
 IF target.id IS NULL OR target.status <> 'live' OR NOT coalesce(target.ko_accepts_requests,false)
    OR NOT public.security_review_stream_can_read(_target) THEN RAISE EXCEPTION 'That host is not taking KickOut requests'; END IF;
 IF target.seller_id=actor THEN RAISE EXCEPTION 'You cannot request your own show'; END IF;
 SELECT id INTO existing FROM public.ko_requests WHERE from_seller_id=actor AND to_stream_id=_target AND status='pending' ORDER BY created_at DESC LIMIT 1;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 IF (SELECT count(*) FROM public.ko_requests WHERE from_seller_id=actor AND created_at>now()-interval '1 minute') >=5
 OR (SELECT count(*) FROM public.ko_requests WHERE from_seller_id=actor AND created_at>now()-interval '1 hour') >=20 THEN RAISE EXCEPTION 'Too many KickOut requests. Please try again later'; END IF;
 SELECT id INTO source FROM public.live_streams WHERE seller_id=actor AND status='live' AND NOT coalesce(is_private,false) ORDER BY started_at DESC NULLS LAST,id LIMIT 1;
 SELECT username,avatar_url INTO who,picture FROM public.profiles WHERE id=actor;
 IF nullif(trim(who),'') IS NULL THEN RAISE EXCEPTION 'Set your username before requesting KickOut'; END IF;
 INSERT INTO public.ko_requests(from_stream_id,from_seller_id,from_username,from_avatar_url,from_viewer_count,to_stream_id,to_seller_id)
 VALUES(source,actor,who,picture,0,_target,target.seller_id) RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.request_member_ko(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.request_member_ko(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.answer_member_ko(_request uuid,_accept boolean) RETURNS public.ko_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.ko_requests; source uuid;
BEGIN
 IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Sign in with an active account'; END IF;
 SELECT * INTO r FROM public.ko_requests WHERE id=_request FOR UPDATE;
 IF r.id IS NULL OR r.to_seller_id<>auth.uid() THEN RAISE EXCEPTION 'Only the receiving host can answer'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'That request has already been answered'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.live_streams WHERE id=r.to_stream_id AND seller_id=auth.uid() AND status='live' AND ko_accepts_requests) THEN RAISE EXCEPTION 'Your show must be live and accepting requests'; END IF;
 IF _accept THEN
   SELECT id INTO source FROM public.live_streams WHERE seller_id=r.from_seller_id AND status='live' AND NOT coalesce(is_private,false) AND public.security_review_stream_can_read(id) ORDER BY started_at DESC NULLS LAST,id LIMIT 1;
   IF source IS NULL THEN RAISE EXCEPTION 'This member is not live yet. Their request stays pending'; END IF;
   UPDATE public.ko_requests SET from_stream_id=source,status='accepted' WHERE id=r.id RETURNING * INTO r;
 ELSE
   UPDATE public.ko_requests SET status='declined' WHERE id=r.id RETURNING * INTO r;
 END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.answer_member_ko(uuid,boolean) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.answer_member_ko(uuid,boolean) TO authenticated,service_role;
-- New writes must derive identity and check eligibility inside the reviewed functions.
REVOKE INSERT,UPDATE,DELETE ON public.ko_requests FROM anon,authenticated;

CREATE TABLE IF NOT EXISTS public.live_chat_notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 stream_id uuid NOT NULL REFERENCES public.live_streams(id),
 author_id uuid NOT NULL, author_username text NOT NULL,
 content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, cleared_at timestamptz
);
GRANT SELECT ON public.live_chat_notes TO anon,authenticated;
GRANT ALL ON public.live_chat_notes TO service_role;
ALTER TABLE public.live_chat_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Current show audience reads notes" ON public.live_chat_notes FOR SELECT TO anon,authenticated
 USING (public.security_review_stream_can_read(stream_id));
CREATE INDEX live_chat_notes_stream_recent_idx ON public.live_chat_notes(stream_id,created_at DESC);
CREATE INDEX live_chat_notes_author_idx ON public.live_chat_notes(author_id);

CREATE OR REPLACE FUNCTION public.post_live_chat_note(_stream uuid,_content text,_minutes integer) RETURNS public.live_chat_notes
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result public.live_chat_notes; who text;
BEGIN
 IF NOT public.is_stream_staff(_stream,auth.uid()) OR NOT public.security_review_stream_can_read(_stream) THEN RAISE EXCEPTION 'Only this show host or an active moderator can post notes'; END IF;
 IF _minutes IS NULL OR _minutes<1 OR _minutes>10 THEN RAISE EXCEPTION 'Choose 1 through 10 minutes'; END IF;
 IF _content IS NULL OR length(trim(_content))<1 OR length(trim(_content))>200 THEN RAISE EXCEPTION 'Notes must contain 1 to 200 characters'; END IF;
 PERFORM 1 FROM public.live_streams WHERE id=_stream AND status='live' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'The show must be live'; END IF;
 SELECT username INTO who FROM public.profiles WHERE id=auth.uid();
 UPDATE public.live_chat_notes SET cleared_at=now() WHERE stream_id=_stream AND cleared_at IS NULL;
 INSERT INTO public.live_chat_notes(stream_id,author_id,author_username,content,expires_at)
 VALUES(_stream,auth.uid(),coalesce(who,'host'),trim(_content),now()+make_interval(mins=>_minutes)) RETURNING * INTO result;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.clear_live_chat_note(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE sid uuid;
BEGIN
 SELECT stream_id INTO sid FROM public.live_chat_notes WHERE id=_id;
 IF sid IS NULL OR NOT public.is_stream_staff(sid,auth.uid()) OR NOT public.security_review_stream_can_read(sid) THEN RAISE EXCEPTION 'Only this show host or an active moderator can clear notes'; END IF;
 PERFORM 1 FROM public.live_streams WHERE id=sid FOR UPDATE;
 UPDATE public.live_chat_notes SET cleared_at=coalesce(cleared_at,now()) WHERE id=_id;
END $$;
REVOKE ALL ON FUNCTION public.post_live_chat_note(uuid,text,integer), public.clear_live_chat_note(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.post_live_chat_note(uuid,text,integer), public.clear_live_chat_note(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.read_live_chat_note(_stream uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('server_now',now(),'note',(
 SELECT to_jsonb(n) FROM public.live_chat_notes n WHERE n.stream_id=_stream
 AND n.cleared_at IS NULL AND n.expires_at>now() AND public.security_review_stream_can_read(_stream)
 AND EXISTS(SELECT 1 FROM public.live_streams s WHERE s.id=_stream AND s.status='live')
 ORDER BY n.created_at DESC,n.id DESC LIMIT 1))
$$;
REVOKE ALL ON FUNCTION public.read_live_chat_note(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.read_live_chat_note(uuid) TO anon,authenticated,service_role;
ALTER PUBLICATION supabase_realtime ADD TABLE public.live_chat_notes;
