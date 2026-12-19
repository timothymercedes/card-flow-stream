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
create schema if not exists storage;
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now());
grant usage on schema storage to service_role, postgres;
alter table public.profiles disable trigger user;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
insert into public.profiles (id, username, avatar_url, store_logo_url, banner_url) values
 ('00000000-0000-0000-0000-0000000000a1', 'meek', 'https://x/storage/v1/object/public/avatars/00000000-0000-0000-0000-0000000000a1/avatar-2.jpg', 'https://x/storage/v1/object/public/listing-images/00000000-0000-0000-0000-0000000000a1/store-logo-b.jpg', null),
 ('00000000-0000-0000-0000-0000000000a2', 'shop', null, null, null);
insert into public.personal_social_media (id, user_id, post_id, object_path, kind, slot) values
 ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000a1', null, '00000000-0000-0000-0000-0000000000a1/p-avatar.jpg', 'image', 'avatar'),
 ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000a1', null, '00000000-0000-0000-0000-0000000000a1/p-cover.jpg', 'image', 'cover0');
insert into storage.objects (bucket_id, name, created_at) values
 ('avatars', '00000000-0000-0000-0000-0000000000a1/avatar-1.jpg', '2026-12-01 10:00+00'),
 ('avatars', '00000000-0000-0000-0000-0000000000a1/avatar-2.jpg', '2026-12-05 11:30+00'),
 ('listing-images', '00000000-0000-0000-0000-0000000000a1/store-logo-a.jpg', '2026-12-02 09:00+00'),
 ('listing-images', '00000000-0000-0000-0000-0000000000a1/store-logo-b.jpg', '2026-12-03 09:00+00'),
 ('listing-images', '00000000-0000-0000-0000-0000000000a1/banner-a.jpg', '2026-12-03 09:05+00'),
 ('listing-images', '00000000-0000-0000-0000-0000000000a1/card-photo.jpg', '2026-12-03 09:06+00'),
 ('personal-profile-media', '00000000-0000-0000-0000-0000000000a1/p-avatar.jpg', '2026-12-06 08:00+00'),
 ('personal-profile-media', '00000000-0000-0000-0000-0000000000a1/p-cover.jpg', '2026-12-06 08:01+00'),
 ('personal-profile-media', '00000000-0000-0000-0000-0000000000a1/unlinked-post-photo.jpg', '2026-12-06 08:02+00'),
 ('personal-profile-media', 'retained/00000000-0000-0000-0000-0000000000a1/deleted-post.jpg', '2026-12-07 08:00+00'),
 ('avatars', '00000000-0000-0000-0000-0000000000ff/avatar-gone.jpg', '2026-11-01 08:00+00'),
 ('avatars', '00000000-0000-0000-0000-0000000000a2/avatar-1.jpg', '2026-12-08 08:00+00');
