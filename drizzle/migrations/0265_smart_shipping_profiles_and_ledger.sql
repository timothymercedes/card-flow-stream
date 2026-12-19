-- PullBid Smart Shipping: seller shipping profiles and the dedicated shipping ledger.
-- NOT APPLIED. Waits for the Owner's release review. Adds two tables and their rules; replaces no live function,
-- touches no order, moves no money. Safe to run twice.

-- 1. Seller shipping profiles: one row per seller; the list and its assignments are validated by the server.
create table if not exists public.seller_shipping_profiles (
  seller_id uuid primary key references public.profiles(id) on delete cascade,
  profiles jsonb not null default '[]'::jsonb,
  assignments jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seller_shipping_profiles_shape check (jsonb_typeof(profiles) = 'array' and jsonb_typeof(assignments) = 'object'),
  constraint seller_shipping_profiles_count check (case when jsonb_typeof(profiles) = 'array' then jsonb_array_length(profiles) <= 20 else false end),
  constraint seller_shipping_profiles_size check (pg_column_size(profiles) <= 65536 and pg_column_size(assignments) <= 16384)
);
alter table public.seller_shipping_profiles enable row level security;
revoke all on public.seller_shipping_profiles from anon, authenticated;
grant select on public.seller_shipping_profiles to authenticated;
grant all on public.seller_shipping_profiles to service_role;
drop policy if exists "Sellers read their own shipping profiles" on public.seller_shipping_profiles;
create policy "Sellers read their own shipping profiles" on public.seller_shipping_profiles
  for select to authenticated using (seller_id = (select auth.uid()));
-- No insert, update or delete policy: browsers cannot write. Saves go through the server, which checks every value.
create or replace function public.seller_shipping_profiles_touch() returns trigger language plpgsql set search_path to '' as $$
begin new.updated_at := now(); new.version := coalesce(old.version, 0) + 1; return new; end $$;
drop trigger if exists seller_shipping_profiles_touch on public.seller_shipping_profiles;
create trigger seller_shipping_profiles_touch before update on public.seller_shipping_profiles
  for each row execute function public.seller_shipping_profiles_touch();

-- 2. Shipping ledger: every cent of shipping money on its own, apart from merchandise, commission, earnings,
--    processing fees and sales tax. Append-only. A correction is a new line that points at the line it corrects.
create table if not exists public.shipping_ledger (
  id bigint generated always as identity primary key,
  order_id uuid not null,
  seller_id uuid not null,
  environment text not null check (environment in ('production', 'test')),
  kind text not null check (kind in (
    'buyer_paid',            -- shipping the buyer paid at checkout
    'postage_purchased',     -- a label or postage actually bought
    'postage_refunded',      -- a voided or refunded label
    'carrier_adjustment',    -- the carrier changed the price afterwards
    'seller_funded',         -- free shipping or a threshold the seller pays for
    'promotion',             -- a shipping promotion, with who pays for it
    'combined_adjustment',   -- a bundle changed what one order's shipping is
    'buyer_refund',          -- shipping returned to the buyer
    'allocation'             -- an Owner-approved decision on unassigned shipping money
  )),
  amount_cents integer not null check (amount_cents <> 0),
  funder text not null check (funder in ('buyer', 'seller', 'platform')),
  reference text not null,
  corrects_id bigint references public.shipping_ledger(id),
  note text,
  actor_id uuid,
  created_at timestamptz not null default now(),
  constraint shipping_ledger_once unique (order_id, kind, reference)
);
create index if not exists shipping_ledger_order on public.shipping_ledger (order_id);
create index if not exists shipping_ledger_seller on public.shipping_ledger (seller_id, created_at desc);
alter table public.shipping_ledger enable row level security;
revoke all on public.shipping_ledger from anon, authenticated;
grant select, insert on public.shipping_ledger to service_role;
-- No policy at all: no browser reads or writes a line. The Owner reads through an Owner-checked server step.
create or replace function public.shipping_ledger_append_only() returns trigger language plpgsql set search_path to '' as $$
begin raise exception 'Shipping ledger lines are permanent. Add a correcting line instead.'; end $$;
drop trigger if exists shipping_ledger_append_only on public.shipping_ledger;
create trigger shipping_ledger_append_only before update or delete on public.shipping_ledger
  for each row execute function public.shipping_ledger_append_only();

-- What is still unassigned on one order: shipping the buyer paid, less postage bought (net of refunds and carrier
-- changes), less shipping returned to the buyer, less what an Owner-approved decision already assigned.
-- Unassigned money is never profit and never earnings.
create or replace function public.shipping_ledger_unassigned_cents(_order_id uuid) returns integer
language sql stable security definer set search_path to '' as $$
  select coalesce(sum(case kind
    when 'buyer_paid' then amount_cents
    when 'postage_purchased' then -amount_cents
    when 'postage_refunded' then amount_cents
    when 'carrier_adjustment' then -amount_cents
    when 'buyer_refund' then -amount_cents
    when 'allocation' then -amount_cents
    else 0 end), 0)::integer
  from public.shipping_ledger where order_id = _order_id and environment = 'production' $$;
revoke all on function public.shipping_ledger_unassigned_cents(uuid) from public, anon, authenticated;
grant execute on function public.shipping_ledger_unassigned_cents(uuid) to service_role;
