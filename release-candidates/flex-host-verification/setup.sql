CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, live_verified boolean, verification_status text, seller_status text);
CREATE TABLE public.live_streams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text,
  mode text NOT NULL DEFAULT 'auction', stream_type text NOT NULL DEFAULT 'auction', status text NOT NULL DEFAULT 'live');
INSERT INTO profiles VALUES
 ('00000000-0000-4000-8000-000000000001', false, 'none', 'none'),      -- plain member
 ('00000000-0000-4000-8000-000000000002', true,  'none', 'none'),      -- live verified
 ('00000000-0000-4000-8000-000000000003', false, 'approved', 'none'),  -- verification approved
 ('00000000-0000-4000-8000-000000000004', false, 'none', 'approved'),  -- approved seller, not verified
 ('00000000-0000-4000-8000-000000000005', false, 'pending', 'pending');
