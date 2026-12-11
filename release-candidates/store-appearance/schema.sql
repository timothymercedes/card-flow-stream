-- Storefront Customization Editor V2 (Owner document, Dec 11 2026).
-- Adds one record per store holding its published look and the owner's unpublished draft, and three
-- entry points. Replaces no existing function, changes no existing table and touches no listing, order,
-- review, follower or money record. Drafts are never readable by anyone but the store's owner.

create table if not exists public.store_appearance (
  seller_id uuid primary key,
  published jsonb not null default '{}'::jsonb,
  draft jsonb,
  published_at timestamptz,
  draft_saved_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint store_appearance_published_shape check (jsonb_typeof(published) = 'object' and octet_length(published::text) <= 40000),
  constraint store_appearance_draft_shape check (draft is null or (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 60000))
);
alter table public.store_appearance enable row level security;
revoke all on public.store_appearance from public, anon, authenticated;
grant all on public.store_appearance to service_role;

create or replace function public.store_appearance_allowed(_seller uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.profiles p where p.id = _seller and p.is_seller is true and p.seller_status = 'approved')
$fn$;

-- The owner's own record: published look and unfinished draft.
create or replace function public.store_appearance_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare me uuid := auth.uid(); r public.store_appearance;
begin
  if me is null then raise exception 'SIGN_IN_REQUIRED'; end if;
  select * into r from public.store_appearance where seller_id = me;
  return jsonb_build_object('published', coalesce(r.published, '{}'::jsonb), 'draft', r.draft,
    'published_at', r.published_at, 'draft_saved_at', r.draft_saved_at, 'allowed', public.store_appearance_allowed(me));
end $fn$;

-- Saves the owner's draft; when _published is given it also becomes the public look.
create or replace function public.store_appearance_save(_draft jsonb, _published jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'SIGN_IN_REQUIRED'; end if;
  if not public.store_appearance_allowed(me) then raise exception 'STORE_NOT_APPROVED'; end if;
  if _draft is not null and jsonb_typeof(_draft) <> 'object' then raise exception 'INVALID_APPEARANCE'; end if;
  if _published is not null and jsonb_typeof(_published) <> 'object' then raise exception 'INVALID_APPEARANCE'; end if;
  if octet_length(coalesce(_draft, '{}'::jsonb)::text) > 60000 or octet_length(coalesce(_published, '{}'::jsonb)::text) > 40000 then
    raise exception 'APPEARANCE_TOO_LARGE'; end if;
  insert into public.store_appearance as s (seller_id, draft, draft_saved_at, published, published_at)
  values (me, _draft, case when _draft is null then null else now() end, coalesce(_published, '{}'::jsonb), case when _published is null then null else now() end)
  on conflict (seller_id) do update set
    draft = excluded.draft, draft_saved_at = excluded.draft_saved_at,
    published = case when _published is null then s.published else excluded.published end,
    published_at = case when _published is null then s.published_at else excluded.published_at end,
    updated_at = now();
  return public.store_appearance_mine();
end $fn$;

-- What every visitor may see: the published look of an approved store, never a draft.
create or replace function public.store_appearance_public(_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $fn$
  select coalesce((select s.published from public.store_appearance s where s.seller_id = _seller and public.store_appearance_allowed(_seller)), '{}'::jsonb)
$fn$;

revoke all on function public.store_appearance_allowed(uuid), public.store_appearance_mine(), public.store_appearance_save(jsonb, jsonb), public.store_appearance_public(uuid) from public, anon, authenticated;
grant execute on function public.store_appearance_mine(), public.store_appearance_save(jsonb, jsonb) to authenticated;
grant execute on function public.store_appearance_public(uuid) to anon, authenticated, service_role;
grant execute on function public.store_appearance_allowed(uuid), public.store_appearance_mine(), public.store_appearance_save(jsonb, jsonb) to service_role;
