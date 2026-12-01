CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
CREATE FUNCTION public.security_actor_active() RETURNS boolean LANGUAGE sql AS $$ select auth.uid() is not null $$;
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(), seller_id uuid, tracking_number text, carrier text,
  prep_status text, packed_at timestamptz, ready_at timestamptz, dropoff_scanned_at timestamptz, shipped_at timestamptz,
  delivered_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.shipping_scans(id uuid primary key default gen_random_uuid(), order_id uuid, scanned_by uuid, code text, kind text,
  result text, prev_status text, new_status text, carrier text, suggested_status text, ai_confidence numeric, ai_metadata jsonb);
