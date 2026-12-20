-- Earlier public pictures and published store designs that never reached the Community Feed, at their original dates.
-- Safe to run again: one post per picture or store, nothing is notified, nothing is changed or removed.
-- Only pictures found by the recovery are considered; pictures uploaded from now on are announced as they are saved.
-- Changes made within thirty minutes of each other give one post (the last picture of the burst).
WITH base AS (
  SELECT substring(avatar_url from '^(https://[^/]+)/storage/v1/object/public/') AS b FROM public.profiles
  WHERE avatar_url ~ '^https://[^/]+/storage/v1/object/public/avatars/' LIMIT 1
), eligible AS (
  SELECT m.id, m.user_id, m.kind, m.bucket, m.object_path, m.uploaded_at, p.username,
         lead(m.uploaded_at) OVER (PARTITION BY m.user_id, m.kind ORDER BY m.uploaded_at, m.id) AS next_at
  FROM public.member_media_history m JOIN public.profiles p ON p.id = m.user_id
  WHERE m.visibility = 'public' AND m.source = 'recovered' AND m.uploaded_at IS NOT NULL AND NOT COALESCE(p.is_demo,false) AND p.username ~ '^[A-Za-z0-9._-]{1,40}$'
    AND split_part(m.object_path,'/',1) = m.user_id::text
    AND ((m.kind = 'profile_picture' AND m.bucket = 'avatars') OR (m.kind IN ('store_logo','store_banner') AND m.bucket = 'listing-images'))
)
INSERT INTO public.posts(user_id, username, caption, image_url, visibility, allow_comments, moderation_status, activity_kind, activity_source_id, activity_href, activity_updated_at, created_at)
SELECT e.user_id, e.username,
       '@'||e.username||CASE e.kind WHEN 'profile_picture' THEN ' updated their profile picture.' WHEN 'store_logo' THEN ' updated their store logo.' ELSE ' updated their store banner.' END,
       base.b||'/storage/v1/object/public/'||e.bucket||'/'||e.object_path, 'public', true, 'approved', e.kind, e.id,
       CASE WHEN e.kind = 'profile_picture' THEN '/@'||e.username ELSE '/seller/'||e.username END, e.uploaded_at, e.uploaded_at
FROM eligible e CROSS JOIN base
WHERE base.b IS NOT NULL AND (e.next_at IS NULL OR e.next_at > e.uploaded_at + interval '30 minutes') AND public.community_activity_preference(e.user_id, e.kind)
  -- A picture changed within thirty minutes of a post the member already has for that kind is part of that post.
  AND NOT EXISTS(SELECT 1 FROM public.posts x WHERE x.user_id = e.user_id AND x.activity_kind = e.kind AND x.created_at BETWEEN e.uploaded_at - interval '30 minutes' AND e.uploaded_at + interval '30 minutes')
ON CONFLICT (user_id, activity_kind, activity_source_id) WHERE activity_kind IS NOT NULL DO NOTHING;

WITH ev AS (
  INSERT INTO public.store_events(seller_id, kind, design_version, first_publication, dedupe_key, created_at)
  SELECT a.seller_id, 'store_update', a.design_version, a.design_version = 1, 'store_update:'||a.seller_id||':'||a.design_version, a.published_at
  FROM public.store_appearance a JOIN public.profiles p ON p.id = a.seller_id
  WHERE a.published_at IS NOT NULL AND a.design_version > 0 AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false)
    AND p.username ~ '^[A-Za-z0-9._-]{1,40}$' AND public.community_activity_preference(a.seller_id,'store_design')
    AND NOT EXISTS(SELECT 1 FROM public.posts x WHERE x.user_id = a.seller_id AND x.activity_kind = 'store_design')
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id, seller_id, design_version, created_at
)
INSERT INTO public.posts(user_id, username, caption, image_url, visibility, allow_comments, moderation_status, activity_kind, activity_source_id, activity_href, activity_updated_at, created_at)
SELECT ev.seller_id, p.username,
       COALESCE(NULLIF(btrim(p.shop_name),''), '@'||p.username)||' (@'||p.username||')'||CASE WHEN ev.design_version = 1 THEN ' just published its store design. Visit the store and rate the layout.' ELSE ' redesigned its store. Take a look and rate the new layout.' END,
       CASE WHEN COALESCE(p.banner_url, p.store_logo_url, p.avatar_url) ~ '^https://' THEN COALESCE(p.banner_url, p.store_logo_url, p.avatar_url) END,
       'public', true, 'approved', 'store_design', ev.id, '/seller/'||p.username, ev.created_at, ev.created_at
FROM ev JOIN public.profiles p ON p.id = ev.seller_id
ON CONFLICT (user_id, activity_kind, activity_source_id) WHERE activity_kind IS NOT NULL DO NOTHING;
