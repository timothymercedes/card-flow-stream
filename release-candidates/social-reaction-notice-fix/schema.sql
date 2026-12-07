-- Replaces ONE function. No table, record, policy or grant changes.
-- Alerts for reactions and replies now use types the bell accepts ('like', 'reply'), and an alert that
-- fails can no longer undo the reaction or comment that was just saved.
CREATE OR REPLACE FUNCTION public.social_apply_action(_source text,_post uuid,_actor uuid,_action text,_kind text DEFAULT 'post',_target uuid DEFAULT NULL,_reaction text DEFAULT NULL,_content text DEFAULT NULL,_parent uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE tbl text; text_col text; author uuid; recipient uuid; uname text; link text; old_reaction text; result_id uuid; parent_post uuid;
BEGIN
IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor) THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF _source='feed' THEN tbl:='post_comments'; text_col:='content'; SELECT user_id INTO author FROM public.posts WHERE id=_post; link:='/feed#post-'||_post;
ELSIF _source='community' THEN tbl:='community_comments'; text_col:='body'; SELECT p.user_id,'/communities/'||c.slug||'#post-'||p.id INTO author,link FROM public.community_posts p JOIN public.communities c ON c.id=p.community_id WHERE p.id=_post;
ELSIF _source='personal' THEN tbl:='personal_social_comments'; text_col:='content'; SELECT p.user_id,'/@'||coalesce(i.username,pr.username)||'#post-'||p.id INTO author,link FROM public.personal_social_posts p JOIN public.profiles pr ON pr.id=p.user_id LEFT JOIN public.personal_social_identities i ON i.user_id=p.user_id WHERE p.id=_post;
ELSE RAISE EXCEPTION 'Unknown content source'; END IF;
IF author IS NULL THEN RAISE EXCEPTION 'Post unavailable'; END IF;
SELECT username INTO uname FROM public.profiles WHERE id=_actor;
PERFORM pg_advisory_xact_lock(hashtextextended(_source||_post::text||_actor::text,0));
IF _action='react' THEN
IF _kind NOT IN ('post','photo','comment') OR _target IS NULL THEN RAISE EXCEPTION 'Invalid reaction target'; END IF;
recipient:=author;
IF _kind='post' AND _target<>_post THEN RAISE EXCEPTION 'Invalid post target'; END IF;
IF _kind='photo' THEN IF _source='personal' THEN IF NOT EXISTS(SELECT 1 FROM public.personal_social_media WHERE id=_target AND post_id=_post AND kind='image' AND slot='post') THEN RAISE EXCEPTION 'Photo unavailable'; END IF; ELSIF _target<>_post THEN RAISE EXCEPTION 'Invalid photo target'; END IF; IF _reaction IS NOT NULL AND _reaction<>'love' THEN RAISE EXCEPTION 'Photos can only be hearted'; END IF; END IF;
IF _kind='comment' THEN EXECUTE format('SELECT post_id,user_id FROM public.%I WHERE id=$1',tbl) INTO parent_post,recipient USING _target; IF parent_post IS DISTINCT FROM _post THEN RAISE EXCEPTION 'Comment unavailable'; END IF; END IF;
IF _reaction IS NOT NULL AND _reaction NOT IN ('like','dislike','love','fire','laugh','money') THEN RAISE EXCEPTION 'Invalid reaction'; END IF;
SELECT reaction INTO old_reaction FROM public.social_content_reactions WHERE source=_source AND target_kind=_kind AND target_id=_target AND user_id=_actor;
IF _reaction IS NULL THEN DELETE FROM public.social_content_reactions WHERE source=_source AND target_kind=_kind AND target_id=_target AND user_id=_actor;
ELSE INSERT INTO public.social_content_reactions(source,post_id,target_kind,target_id,user_id,reaction) VALUES(_source,_post,_kind,_target,_actor,_reaction) ON CONFLICT(source,target_kind,target_id,user_id) DO UPDATE SET reaction=excluded.reaction;
IF old_reaction IS DISTINCT FROM _reaction AND recipient<>_actor THEN BEGIN PERFORM public.notify_user(_user_id=>recipient,_type=>'like',_category=>'social',_body=>'@'||coalesce(uname,'Collector')||' reacted '||_reaction||' to your '||_kind,_link=>link||CASE WHEN _kind='comment' THEN '&comment='||_target ELSE '' END); EXCEPTION WHEN OTHERS THEN NULL; END; END IF; END IF; RETURN _target;
ELSIF _action='comment' THEN
IF length(btrim(coalesce(_content,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Comment must contain 1 to 2000 characters'; END IF;
IF _parent IS NOT NULL THEN EXECUTE format('SELECT post_id,user_id FROM public.%I WHERE id=$1',tbl) INTO parent_post,recipient USING _parent; IF parent_post IS DISTINCT FROM _post THEN RAISE EXCEPTION 'Reply must belong to the same post'; END IF; END IF;
IF _source='feed' THEN INSERT INTO public.post_comments(post_id,user_id,username,content,parent_comment_id) VALUES(_post,_actor,coalesce(uname,'Collector'),btrim(_content),_parent) RETURNING id INTO result_id; ELSE EXECUTE format('INSERT INTO public.%I(post_id,user_id,%I,parent_comment_id) VALUES($1,$2,$3,$4) RETURNING id',tbl,text_col) INTO result_id USING _post,_actor,btrim(_content),_parent; END IF;
IF _parent IS NOT NULL AND recipient<>_actor THEN BEGIN PERFORM public.notify_user(_user_id=>recipient,_type=>'reply',_category=>'social',_body=>'@'||coalesce(uname,'Collector')||' replied to your comment: '||left(btrim(_content),120),_link=>link||'&comment='||result_id); EXCEPTION WHEN OTHERS THEN NULL; END; END IF;
IF author<>_actor AND (recipient IS NULL OR recipient<>author) THEN BEGIN PERFORM public.notify_user(_user_id=>author,_type=>'comment',_category=>'social',_body=>'@'||coalesce(uname,'Collector')||' commented on your post: '||left(btrim(_content),120),_link=>link||'&comment='||result_id); EXCEPTION WHEN OTHERS THEN NULL; END; END IF; RETURN result_id;
ELSIF _action IN ('edit_comment','delete_comment') THEN
EXECUTE format('SELECT post_id,user_id FROM public.%I WHERE id=$1',tbl) INTO parent_post,recipient USING _target;
IF parent_post IS DISTINCT FROM _post OR recipient IS DISTINCT FROM _actor THEN RAISE EXCEPTION 'Only the comment author can change it'; END IF;
IF _action='delete_comment' THEN EXECUTE format('DELETE FROM public.%I WHERE id=$1',tbl) USING _target; ELSE IF length(btrim(coalesce(_content,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Comment must contain 1 to 2000 characters'; END IF; EXECUTE format('UPDATE public.%I SET %I=$1 WHERE id=$2',tbl,text_col) USING btrim(_content),_target; END IF; RETURN _target;
END IF; RAISE EXCEPTION 'Unknown interaction'; END $$;
