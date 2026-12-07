REVOKE ALL ON public.post_reposts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.post_share_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.post_reposts TO service_role;
GRANT ALL ON public.post_share_events TO service_role;