-- Customize PullBid Live: the company presentation of the public website (footer, company pages, announcement, contact
-- details), edited by the Owner only. Adds three record stores and seven steps; replaces nothing that exists.
-- Legal agreements are NOT kept here: they stay in their own approved documents with their acceptance records.
create table public.site_content_state (
  id boolean primary key default true check (id),
  draft jsonb, draft_updated_at timestamptz, draft_updated_by uuid,
  published jsonb, published_version integer, published_at timestamptz
);
create table public.site_content_versions (
  version integer primary key check (version > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  published_by uuid not null, published_at timestamptz not null default now(),
  note text, restored_from integer
);
create table public.site_content_events (
  id bigint generated always as identity primary key,
  actor uuid not null, action text not null check (action in ('draft_saved', 'draft_reset', 'published', 'restored')),
  version integer, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
insert into public.site_content_state (id) values (true);

alter table public.site_content_state enable row level security;
alter table public.site_content_versions enable row level security;
alter table public.site_content_events enable row level security;
revoke all on public.site_content_state, public.site_content_versions, public.site_content_events from public, anon, authenticated;
grant select, insert, update on public.site_content_state to service_role;
grant select, insert on public.site_content_versions, public.site_content_events to service_role;

-- Published versions and the change history are permanent: no one, including the server, may alter or remove them.
create function public.site_content_keep() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'SITE_CONTENT_RECORD_IS_PERMANENT'; end $$;
create trigger site_content_versions_keep before update or delete on public.site_content_versions for each row execute function public.site_content_keep();
create trigger site_content_events_keep before update or delete on public.site_content_events for each row execute function public.site_content_keep();
create trigger site_content_versions_keep_all before truncate on public.site_content_versions for each statement execute function public.site_content_keep();
create trigger site_content_events_keep_all before truncate on public.site_content_events for each statement execute function public.site_content_keep();
create trigger site_content_state_keep before delete on public.site_content_state for each row execute function public.site_content_keep();

-- The Owner, read fresh on every call. Administrators, Moderators, Support and Founders are refused.
create function public.site_content_owner(_actor uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if _actor is null or not exists (select 1 from public.user_roles where user_id = _actor and role = 'owner'::app_role) then
    raise exception 'SITE_CONTENT_OWNER_ONLY';
  end if;
end $$;
create function public.site_content_accept(_content jsonb) returns void language plpgsql immutable set search_path = public as $$
begin
  if _content is null or jsonb_typeof(_content) <> 'object' then raise exception 'SITE_CONTENT_INVALID'; end if;
  if octet_length(_content::text) > 400000 then raise exception 'SITE_CONTENT_TOO_LARGE'; end if;
end $$;

-- What every visitor reads: the published content only, never a draft.
create function public.site_content_public() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version', published_version, 'published_at', published_at, 'content', published) from public.site_content_state where id
$$;

create function public.site_content_read(_actor uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.site_content_state;
begin
  perform public.site_content_owner(_actor);
  select * into s from public.site_content_state where id;
  return jsonb_build_object(
    'draft', s.draft, 'draft_updated_at', s.draft_updated_at, 'published', s.published, 'published_version', s.published_version, 'published_at', s.published_at,
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'published_at', v.published_at, 'note', v.note, 'restored_from', v.restored_from) order by v.version desc) from (select * from public.site_content_versions order by version desc limit 50) v), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'action', e.action, 'version', e.version, 'created_at', e.created_at) order by e.id desc) from (select * from public.site_content_events order by id desc limit 50) e), '[]'::jsonb));
end $$;

create function public.site_content_save_draft(_actor uuid, _content jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare t timestamptz := clock_timestamp();
begin
  perform public.site_content_owner(_actor);
  perform public.site_content_accept(_content);
  update public.site_content_state set draft = _content, draft_updated_at = t, draft_updated_by = _actor where id;
  insert into public.site_content_events (actor, action, details) values (_actor, 'draft_saved', jsonb_build_object('bytes', octet_length(_content::text)));
  return jsonb_build_object('ok', true, 'draft_updated_at', t);
end $$;

create function public.site_content_reset_draft(_actor uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.site_content_owner(_actor);
  update public.site_content_state set draft = null, draft_updated_at = null, draft_updated_by = null where id;
  insert into public.site_content_events (actor, action) values (_actor, 'draft_reset');
  return jsonb_build_object('ok', true);
end $$;

-- Publishing keeps a permanent numbered copy. Two publishes at the same moment queue on the state row, so numbers never collide.
create function public.site_content_publish(_actor uuid, _content jsonb, _note text default null, _restored_from integer default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare v integer; t timestamptz := clock_timestamp();
begin
  perform public.site_content_owner(_actor);
  perform public.site_content_accept(_content);
  perform 1 from public.site_content_state where id for update;
  select coalesce(max(version), 0) + 1 into v from public.site_content_versions;
  insert into public.site_content_versions (version, content, published_by, published_at, note, restored_from) values (v, _content, _actor, t, nullif(left(btrim(coalesce(_note, '')), 200), ''), _restored_from);
  update public.site_content_state set published = _content, published_version = v, published_at = t, draft = null, draft_updated_at = null, draft_updated_by = null where id;
  insert into public.site_content_events (actor, action, version, details) values (_actor, case when _restored_from is null then 'published' else 'restored' end, v, case when _restored_from is null then '{}'::jsonb else jsonb_build_object('restored_from', _restored_from) end);
  return jsonb_build_object('ok', true, 'version', v, 'published_at', t);
end $$;

create function public.site_content_version(_actor uuid, _version integer) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c jsonb;
begin
  perform public.site_content_owner(_actor);
  select content into c from public.site_content_versions where version = _version;
  if c is null then raise exception 'SITE_CONTENT_VERSION_NOT_FOUND'; end if;
  return c;
end $$;

create function public.site_content_restore(_actor uuid, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return public.site_content_publish(_actor, public.site_content_version(_actor, _version), 'Restored version ' || _version, _version);
end $$;

-- Only the published content is readable from a browser. Every other step runs on the server, after it has confirmed the
-- signed-in Owner and the unlocked personal staff code; the Owner check above is repeated here on every call.
revoke all on function public.site_content_keep(), public.site_content_owner(uuid), public.site_content_accept(jsonb), public.site_content_read(uuid), public.site_content_save_draft(uuid, jsonb),
  public.site_content_reset_draft(uuid), public.site_content_publish(uuid, jsonb, text, integer), public.site_content_version(uuid, integer), public.site_content_restore(uuid, integer), public.site_content_public() from public, anon, authenticated;
grant execute on function public.site_content_read(uuid), public.site_content_save_draft(uuid, jsonb), public.site_content_reset_draft(uuid), public.site_content_publish(uuid, jsonb, text, integer),
  public.site_content_version(uuid, integer), public.site_content_restore(uuid, integer), public.site_content_public() to service_role;
grant execute on function public.site_content_public() to anon, authenticated;
