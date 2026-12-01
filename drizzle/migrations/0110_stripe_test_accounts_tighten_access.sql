REVOKE ALL ON public.stripe_test_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stripe_test_accounts TO authenticated;
GRANT ALL ON public.stripe_test_accounts TO service_role;