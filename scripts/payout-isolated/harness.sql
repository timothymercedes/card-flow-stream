CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ select nullif(current_setting('test.role', true),'') $$;
CREATE TYPE public.shipping_status AS ENUM ('pending_shipment','label_created','shipped','in_transit','delivered','delivery_failed','returned','lost_package');
CREATE TYPE public.seller_trust_tier AS ENUM ('new','bronze','silver','gold','platinum','diamond');
CREATE TYPE public.dispute_lifecycle AS ENUM ('opened','evidence_pending','under_review','escalated','resolved_refund','resolved_rebook','resolved_partial','rejected','closed');
CREATE TYPE public.insurance_claim_status AS ENUM ('draft','submitted','under_review','approved','denied','paid');
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TABLE public.user_roles(user_id uuid, role app_role);
CREATE FUNCTION public.has_role(uuid, app_role) RETURNS boolean LANGUAGE sql AS $$ select exists(select 1 from user_roles where user_id=$1 and role=$2) $$;
CREATE TABLE public.notifications(id uuid primary key default gen_random_uuid(), user_id uuid, type text, body text, link text);
CREATE FUNCTION public.notify_user(_user_id uuid,_type text,_category text,_body text,_link text) RETURNS uuid LANGUAGE sql AS $$ insert into notifications(user_id,type,body,link) values($1,$2,$4,$5) returning id $$;
CREATE TABLE public.profiles(id uuid primary key, created_at timestamptz default now() - interval '1 year');
CREATE TABLE public.orders(id uuid primary key default gen_random_uuid(), seller_id uuid, buyer_id uuid, title text default 'Card',
  amount numeric default 50, seller_payout_amount numeric default 100, payment_status text default 'paid', refunded_amount numeric default 0,
  status text default 'pending', shipping_status shipping_status default 'label_created', tracking_number text default '9400111111111111111111',
  first_scan_at timestamptz, shipped_at timestamptz, delivered_at timestamptz, lost_marked_at timestamptz, insurance_status text default 'none',
  payout_eligible_at timestamptz, payout_paid_at timestamptz, payout_paid_amount_cents bigint default 0, payout_held boolean default false,
  is_late_shipment boolean default false, label_purchased_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.shipment_events(order_id uuid, shipping_status shipping_status, source text, tracking_status text, location text, message text, raw jsonb);
CREATE TABLE public.disputes(id uuid primary key default gen_random_uuid(), order_id uuid, status text default 'open', lifecycle_status dispute_lifecycle default 'opened', closed_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.fraud_flags(id uuid primary key default gen_random_uuid(), user_id uuid, flag_type text, severity text, auto_action text, details jsonb, resolved_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.insurance_claims(order_id uuid, status insurance_claim_status, created_at timestamptz default now());
CREATE TABLE public.account_link_reviews(user_a uuid, user_b uuid, status text);
CREATE TABLE public.seller_trust(user_id uuid primary key, completed_deliveries int default 0, tier seller_trust_tier default 'new',
  instant_release_pct int default 10, pending_release_pct int default 90, manual_override_pct int, frozen boolean default false,
  dispute_rate_30d numeric, chargeback_rate_30d numeric, risk_flags jsonb, updated_at timestamptz);
