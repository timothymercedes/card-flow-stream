
-- ===== starting rows and one-time fills (existing records are only brought up to date, never removed) =====
-- Private beta gate: installed switched OFF. PullBid Live stays a regular public website until the Owner decides otherwise.
INSERT INTO public.beta_runtime_config(id, enabled) VALUES (true, false) ON CONFLICT (id) DO NOTHING;
-- PB Hub launch switch: this insert is what 0232 recorded (open). The Owner then chose CLOSED; pb-hub-closed.sql (0233)
-- sets that, so the pair always ends closed.
INSERT INTO public.pb_hub_launch(id, enabled, phase2_ready) VALUES (true, true, true) ON CONFLICT (id) DO NOTHING;
-- payment_environment_config deliberately gets NO row: an absent row means "live", so no test payout path opens.
UPDATE public.shippo_webhook_events SET processed_at = received_at, claimed_at = received_at WHERE processed_at IS NULL OR claimed_at > received_at;
INSERT INTO public.stream_input_issuance (live_input_id, user_id)
SELECT cf_live_input_id, user_id FROM public.obs_profiles WHERE cf_live_input_id ~* '^[a-f0-9]{32}$' ON CONFLICT DO NOTHING;
INSERT INTO public.stream_input_issuance (live_input_id, user_id)
SELECT c.cf_live_input_id, s.seller_id FROM public.live_stream_credentials c JOIN public.live_streams s ON s.id = c.stream_id
WHERE c.cf_live_input_id ~* '^[a-f0-9]{32}$' ON CONFLICT DO NOTHING;
UPDATE public.stories s SET avatar_url = p.avatar_url FROM public.profiles p WHERE p.id = s.user_id AND s.deleted_at IS NULL AND s.avatar_url IS DISTINCT FROM p.avatar_url;
UPDATE public.live_stream_presence s SET avatar_url = p.avatar_url FROM public.profiles p WHERE p.id = s.user_id AND s.avatar_url IS DISTINCT FROM p.avatar_url;
UPDATE public.stream_collab_participants s SET avatar_url = p.avatar_url FROM public.profiles p WHERE p.id = s.user_id AND s.avatar_url IS DISTINCT FROM p.avatar_url;
UPDATE public.stream_cohost_tracks s SET avatar_url = p.avatar_url FROM public.profiles p WHERE p.id = s.user_id AND s.avatar_url IS DISTINCT FROM p.avatar_url;
-- Pictures saved before this change: register each one against the record that already shows it, so the picture
-- checks added here keep serving them. Team Testing started empty and never needed this; a database with records does.
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'profiles', t.id, m.f[1], m.f[2] FROM public.profiles t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'profiles' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'listings', t.id, m.f[1], m.f[2] FROM public.listings t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'listings' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'orders', t.id, m.f[1], m.f[2] FROM public.orders t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'orders' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'vault_cards', t.id, m.f[1], m.f[2] FROM public.vault_cards t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'vault_cards' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'posts', t.id, m.f[1], m.f[2] FROM public.posts t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'posts' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'community_posts', t.id, m.f[1], m.f[2] FROM public.community_posts t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'community_posts' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'communities', t.id, m.f[1], m.f[2] FROM public.communities t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'communities' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'live_streams', t.id, m.f[1], m.f[2] FROM public.live_streams t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'live_streams' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'scheduled_shows', t.id, m.f[1], m.f[2] FROM public.scheduled_shows t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'scheduled_shows' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
INSERT INTO public.storage_media_bindings(parent_table, parent_id, bucket_id, object_path)
SELECT DISTINCT 'tutorials', t.id, m.f[1], m.f[2] FROM public.tutorials t
CROSS JOIN LATERAL jsonb_each(to_jsonb(t)) e
CROSS JOIN LATERAL jsonb_path_query(e.value, '$.** ? (@.type() == "string")') j(v)
CROSS JOIN LATERAL regexp_match(j.v #>> '{}', '/storage/v1/object/(?:public|sign|authenticated)/([a-z0-9-]+)/([^?#]+)') m(f)
WHERE e.key IN ('image_url','back_image_url','original_image_url','ai_image_url','image_gallery','product_details','images','photos','photo_urls','avatar_url','banner_url','store_logo_url','logo_url','cover_url','thumbnail_url','item_image_url','video_url')
  AND m.f IS NOT NULL AND m.f[1] IN ('avatars','listing-images','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images')
  AND m.f[2] !~ '(^|/)[.][.]?(/|$)' AND (m.f[1] NOT IN ('vault-images','order-snapshots') OR 'tutorials' IN ('vault_cards','orders'))
ON CONFLICT DO NOTHING;
