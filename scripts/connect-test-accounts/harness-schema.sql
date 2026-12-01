-- Production-shaped stubs for the objects the test-account migration touches.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, stripe_onboarding_status text NOT NULL DEFAULT 'not_started');
CREATE TABLE public.stripe_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL UNIQUE, stripe_account_id text NOT NULL UNIQUE,
  charges_enabled boolean NOT NULL DEFAULT false, payouts_enabled boolean NOT NULL DEFAULT false, details_submitted boolean NOT NULL DEFAULT false);
GRANT ALL ON public.profiles, public.stripe_accounts TO service_role;
INSERT INTO public.profiles (id) VALUES ('00000000-0000-4000-8000-00000000000a'), ('00000000-0000-4000-8000-00000000000b'), ('00000000-0000-4000-8000-00000000000c');
INSERT INTO public.stripe_accounts (seller_id, stripe_account_id, charges_enabled, payouts_enabled, details_submitted)
  VALUES ('00000000-0000-4000-8000-00000000000c', 'acct_LIVEseller1', true, true, true);
