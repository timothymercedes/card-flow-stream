-- Member media history (PREPARED, NOT APPLIED). Owner directive Dec 19 2026.
-- Records pictures members already uploaded (profile pictures, covers, store logos and banners) with their
-- original upload time, so earlier pictures can be shown in Photos without anyone uploading again.
-- It copies no file and deletes nothing. Every recovered record starts private: only its owner sees it, and
-- only the owner can choose to show it. Deleted posts kept for staff ("retained/") and files of accounts that
-- no longer exist are never recorded.
create table if not exists public.member_media_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('profile_picture','cover_photo','store_logo','store_banner','photo')),
  bucket text not null,
  object_path text not null,
  uploaded_at timestamptz,
  is_current boolean not null default false,
  visibility text not null default 'private' check (visibility in ('private','public')),
  source text not null default 'recovered' check (source in ('recovered','upload')),
  recorded_at timestamptz not null default now(),
  constraint member_media_history_file_once unique (bucket, object_path)
);
comment on column public.member_media_history.uploaded_at is 'Original upload time from storage; null when unknown, never estimated.';
create index if not exists member_media_history_owner on public.member_media_history (user_id, kind, uploaded_at desc);
alter table public.member_media_history enable row level security;
revoke all on public.member_media_history from anon, authenticated;
grant select on public.member_media_history to authenticated;
grant all on public.member_media_history to service_role;
drop policy if exists "member_media_history owner reads" on public.member_media_history;
create policy "member_media_history owner reads" on public.member_media_history for select to authenticated using (user_id = auth.uid());

-- The owner alone chooses whether one of their recovered pictures is shown.
create or replace function public.set_member_media_visibility(_id uuid, _visibility text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or _visibility not in ('private','public') then return false; end if;
  update public.member_media_history set visibility = _visibility where id = _id and user_id = auth.uid();
  return found;
end $$;
revoke all on function public.set_member_media_visibility(uuid, text) from public, anon;
grant execute on function public.set_member_media_visibility(uuid, text) to authenticated;

-- One-time (repeatable) recovery from files that already exist. Safe to run again: a file is recorded once.
create or replace function public.recover_member_media() returns table (recorded integer, already integer, skipped integer)
language plpgsql security definer set search_path = public as $$
declare n_new integer := 0; n_total integer := 0; n_skip integer := 0;
begin
  create temporary table _found on commit drop as
  select o.bucket_id as bucket, o.name as object_path, o.created_at as uploaded_at,
         case when split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then split_part(o.name, '/', 1)::uuid end as owner,
         case when o.bucket_id = 'avatars' then 'profile_picture'
              when o.bucket_id = 'listing-images' and o.name ~ '/store-logo-' then 'store_logo'
              when o.bucket_id = 'listing-images' and o.name ~ '/banner-' then 'store_banner'
              when o.bucket_id = 'personal-profile-media' then (select case when m.slot = 'avatar' then 'profile_picture' when m.slot like 'cover%' then 'cover_photo' end from public.personal_social_media m where m.object_path = o.name and m.post_id is null) end as kind
  from storage.objects o
  where o.bucket_id in ('avatars', 'listing-images', 'personal-profile-media') and o.name not like 'retained/%';
  select count(*) into n_skip from _found f where f.kind is null or f.owner is null or not exists (select 1 from public.profiles p where p.id = f.owner);
  select count(*) into n_total from _found f where f.kind is not null and f.owner is not null and exists (select 1 from public.profiles p where p.id = f.owner);
  with ins as (
    insert into public.member_media_history (user_id, kind, bucket, object_path, uploaded_at, is_current, visibility, source)
    select f.owner, f.kind, f.bucket, f.object_path, f.uploaded_at,
           coalesce(case f.kind when 'profile_picture' then p.avatar_url like '%' || f.object_path or f.bucket = 'personal-profile-media'
                                when 'store_logo' then p.store_logo_url like '%' || f.object_path
                                when 'store_banner' then p.banner_url like '%' || f.object_path
                                else true end, false),
           'private', 'recovered'
    from _found f join public.profiles p on p.id = f.owner
    where f.kind is not null
    on conflict on constraint member_media_history_file_once do nothing
    returning 1)
  select count(*) into n_new from ins;
  return query select n_new, n_total - n_new, n_skip;
end $$;
revoke all on function public.recover_member_media() from public, anon, authenticated;
grant execute on function public.recover_member_media() to service_role;

-- Approved by the Owner Dec 19 2026 02:54 UTC: run the reviewed recovery once.
select * from public.recover_member_media();
