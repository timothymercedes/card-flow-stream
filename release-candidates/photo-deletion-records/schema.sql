-- Permanent picture deletion records (PREPARED, NOT APPLIED). Owner directive Dec 20 2026.
-- When a member deletes a picture from Photos, the place it was stored is recorded here for good. A recorded
-- place can never be written into member_media_history again, so recovery, synchronization or any later code
-- cannot bring a deleted picture back. It changes no existing record, moves no file and touches no Vault card,
-- Community post, reaction or comment. Safe to run twice.
create table if not exists public.member_media_deletions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,
  bucket text not null,
  object_path text not null,
  file_removed boolean not null default true,
  deleted_at timestamptz not null default now(),
  constraint member_media_deletions_file_once unique (bucket, object_path)
);
comment on table public.member_media_deletions is 'Pictures their owners deleted on purpose. Kept permanently; never read by browsers.';
comment on column public.member_media_deletions.user_id is 'The member who deleted it. Not linked to the account, so the record outlives it.';
create index if not exists member_media_deletions_owner on public.member_media_deletions (user_id, deleted_at desc);
alter table public.member_media_deletions enable row level security;
-- No browser access at all: no policy, no grant. The server may read and add, never change or remove.
revoke all on public.member_media_deletions from public, anon, authenticated, service_role;
grant select, insert on public.member_media_deletions to service_role;

-- A deleted picture is never recorded again. An attempt to add it is skipped quietly (recovery and
-- synchronization carry on with their other pictures); moving another record onto a deleted place is refused.
create or replace function public.member_media_deletion_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.member_media_deletions d where d.bucket = new.bucket and d.object_path = new.object_path) then
    if tg_op = 'INSERT' then return null; end if;
    raise exception 'This picture was deleted by its owner and cannot be recorded again.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.member_media_deletion_guard() from public, anon, authenticated;
drop trigger if exists member_media_deletion_guard on public.member_media_history;
create trigger member_media_deletion_guard before insert or update of bucket, object_path on public.member_media_history
  for each row execute function public.member_media_deletion_guard();

-- One step for the server: write the permanent record(s) and remove the history record together, or neither.
-- _origin_*: the public place a hidden picture came from, recorded as well so neither place can come back.
create or replace function public.delete_member_media(_user uuid, _id uuid, _origin_bucket text default null, _origin_path text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.member_media_history%rowtype;
begin
  select * into r from public.member_media_history where id = _id and user_id = _user for update;
  if not found or r.is_current then return false; end if;
  insert into public.member_media_deletions (user_id, kind, bucket, object_path)
  values (r.user_id, r.kind, r.bucket, r.object_path) on conflict on constraint member_media_deletions_file_once do nothing;
  if _origin_bucket is not null and _origin_path is not null and _origin_path like r.user_id::text || '/%' then
    insert into public.member_media_deletions (user_id, kind, bucket, object_path)
    values (r.user_id, r.kind, _origin_bucket, _origin_path) on conflict on constraint member_media_deletions_file_once do nothing;
  end if;
  delete from public.member_media_history where id = r.id;
  return true;
end $$;
revoke all on function public.delete_member_media(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.delete_member_media(uuid, uuid, text, text) to service_role;
