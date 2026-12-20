-- Rehearsal seed. Never run against the shared database.
create table public.t_results (n serial primary key, name text, ok boolean, got text);
grant all on public.t_results to public; grant all on sequence public.t_results_n_seq to public;
create function public.t(_name text, _who text, _sql text, _want text) returns void language plpgsql as $$
declare got text;
begin
  begin
    if _who is null then execute 'set local role service_role';
    elsif _who = 'anon' then execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true);
    else perform set_config('request.jwt.claims', json_build_object('sub', _who, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
    execute 'with r as (' || _sql || ') select coalesce((select string_agg(x, ''|'') from (select (select e.value #>> ''{}'' from jsonb_each(to_jsonb(r)) e limit 1) as x from r) q), ''NONE'')' into got;
  exception when others then got := 'ERROR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  insert into public.t_results(name, ok, got) values (_name, got like _want, got);
end $$;
create function public.chk(_name text, _sql text, _want text) returns void language plpgsql as $$
declare got text; begin execute _sql into got; insert into public.t_results(name, ok, got) values (_name, coalesce(got,'null') = _want, got); end $$;

-- Stand-ins for the store design tables, shaped as on the live database (read Dec 20 2026).
create table public.store_appearance (seller_id uuid primary key, published jsonb, draft jsonb, published_at timestamptz, draft_saved_at timestamptz, updated_at timestamptz default now(), design_version integer not null default 0, last_announced_at timestamptz, announce_next boolean not null default false);
create table public.store_events (id uuid primary key default gen_random_uuid(), seller_id uuid not null, kind text not null check (kind in ('store_update','price_drop','restock')), source_id uuid, design_version integer, first_publication boolean not null default false, old_price numeric, new_price numeric, dedupe_key text not null unique, created_at timestamptz not null default now());
alter table public.follows add column if not exists notify_store_update boolean not null default false;
create or replace function public.store_pair_blocked(_a uuid, _b uuid) returns boolean language sql stable as $$ select false $$;
create or replace function public.store_design_version() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then new.design_version := case when new.published_at is not null then 1 else 0 end;
  elsif new.published_at is not null and (old.published_at is null or new.published is distinct from old.published) then new.design_version := old.design_version + 1;
  else new.design_version := old.design_version; end if;
  return new;
end $$;
create trigger store_design_version before insert or update on public.store_appearance for each row execute function public.store_design_version();

-- The live guards on posts, so the rehearsal refuses what the live database refuses.
create or replace function public.guard_social_soft_delete() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if current_setting('app.soft_delete', true) = 'on' or auth.role() = 'service_role' then return new; end if;
  if old.deleted_at is not null then raise exception 'Deleted content cannot be changed'; end if;
  if new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by or new.deletion_reason is distinct from old.deletion_reason or new.previous_visibility is distinct from old.previous_visibility or new.retain_until is distinct from old.retain_until then raise exception 'Use the delete action to delete content'; end if;
  return new;
end $$;
drop trigger if exists posts_guard_soft_delete on public.posts;
create trigger posts_guard_soft_delete before update on public.posts for each row execute function public.guard_social_soft_delete();
create or replace function public.guard_social_post_moderation() returns trigger language plpgsql set search_path to 'public' as $$ begin if current_user in ('anon','authenticated') and ((tg_op='INSERT' and (new.moderation_status is distinct from 'approved' or new.moderation_reason is not null)) or (tg_op='UPDATE' and (new.moderation_status is distinct from old.moderation_status or new.moderation_reason is distinct from old.moderation_reason))) then raise exception 'Moderation fields require authorized review'; end if; return new; end $$;
drop trigger if exists social_post_moderation_guard on public.posts;
create trigger social_post_moderation_guard before insert or update on public.posts for each row execute function public.guard_social_post_moderation();

-- The shape rule on posts as it is on the live database (read Dec 20 2026).
alter table public.posts drop constraint if exists posts_community_activity_shape;
alter table public.posts add constraint posts_community_activity_shape check ((activity_kind IS NULL AND activity_source_id IS NULL AND activity_href IS NULL AND activity_updated_at IS NULL) OR (activity_kind = ANY (ARRAY['vault_announcement','vault_item','show','seller','achievement','trade','merchandise','store_design']) AND activity_source_id IS NOT NULL AND activity_href IS NOT NULL AND activity_updated_at IS NOT NULL AND char_length(activity_href) <= 500 AND activity_href ~ '^/[A-Za-z0-9/@._?=&%#:-]+$' AND activity_href !~ '^//'));
alter table public.profiles disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000a5');
insert into public.profiles (id, username, shop_name, is_seller, seller_status, avatar_url, store_logo_url, banner_url) values
 ('00000000-0000-0000-0000-0000000000a1', 'meek', 'Meek Finds', true, 'approved', 'https://x.test/storage/v1/object/public/avatars/00000000-0000-0000-0000-0000000000a1/avatar-1.jpg', 'https://x.test/storage/v1/object/public/listing-images/00000000-0000-0000-0000-0000000000a1/store-logo-a.jpg', null),
 ('00000000-0000-0000-0000-0000000000a2', 'newshop', null, true, 'pending', null, 'https://x.test/storage/v1/object/public/listing-images/00000000-0000-0000-0000-0000000000a2/store-logo-a.jpg', null),
 ('00000000-0000-0000-0000-0000000000a3', 'viewer', null, false, 'none', null, null, null),
 ('00000000-0000-0000-0000-0000000000a4', 'older', 'Older Store', true, 'approved', 'https://x.test/storage/v1/object/public/avatars/00000000-0000-0000-0000-0000000000a4/avatar-9.jpg', null, null);
insert into public.personal_social_identities (user_id, username, display_name, audience) values ('00000000-0000-0000-0000-0000000000a1', 'meek', 'Meek', 'only_me');
