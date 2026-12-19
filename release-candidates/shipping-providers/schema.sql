-- Shipping providers: the Owner's on/off switch for each postage provider (EasyPost primary, Shippo backup).
-- Adds two small tables and one function. Replaces no live function and touches no order, label or ledger line.
-- Safe to run twice.
create table if not exists public.shipping_provider_settings (
  provider text primary key check (provider in ('easypost', 'shippo')),
  enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.shipping_provider_settings (provider, enabled) values ('easypost', true), ('shippo', true) on conflict (provider) do nothing;
-- Every change, permanently: who, when, what and why.
create table if not exists public.shipping_provider_settings_history (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('easypost', 'shippo')),
  enabled boolean not null,
  changed_by uuid not null,
  reason text not null check (length(btrim(reason)) between 3 and 300),
  changed_at timestamptz not null default now()
);
alter table public.shipping_provider_settings enable row level security;
alter table public.shipping_provider_settings_history enable row level security;
-- No policy: no browser reads or writes these. The server reads them; only the function below changes them.
revoke all on public.shipping_provider_settings, public.shipping_provider_settings_history from public, anon, authenticated, service_role;
grant select on public.shipping_provider_settings, public.shipping_provider_settings_history to service_role;

create or replace function public.set_shipping_provider_enabled(_actor uuid, _provider text, _enabled boolean, _reason text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if _actor is null or not exists (select 1 from public.user_roles r where r.user_id = _actor and r.role::text = 'owner') then
    raise exception 'Only the Owner can change shipping providers.';
  end if;
  if _provider is null or _provider not in ('easypost', 'shippo') then raise exception 'Unknown shipping provider.'; end if;
  if _enabled is null then raise exception 'Say whether the provider is on or off.'; end if;
  if _reason is null or length(btrim(_reason)) < 3 or length(btrim(_reason)) > 300 then raise exception 'A reason of 3 to 300 characters is required.'; end if;
  update public.shipping_provider_settings s set enabled = _enabled, updated_by = _actor, updated_at = now() where s.provider = _provider;
  insert into public.shipping_provider_settings_history (provider, enabled, changed_by, reason) values (_provider, _enabled, _actor, btrim(_reason));
end $$;
revoke all on function public.set_shipping_provider_enabled(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_shipping_provider_enabled(uuid, text, boolean, text) to service_role;
