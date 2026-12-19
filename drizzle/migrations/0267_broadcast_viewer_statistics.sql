-- Broadcast viewer statistics (Owner directive Dec 19 2026): unique viewers, the highest number watching at one
-- moment, and guests who joined the stage, kept after a broadcast ends. Viewer presence rows are deleted as each
-- viewer leaves, so none of this existed afterwards. Additive: three tables, two recording triggers, one read step.
-- It changes no existing table, function, show, order or balance. Safe to run twice.
create table if not exists public.broadcast_stats_settings (
  id boolean primary key default true check (id),
  tracking_since timestamptz not null default now()
);
insert into public.broadcast_stats_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.live_stream_attendance (
  stream_id uuid not null references public.live_streams(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'viewer' check (role in ('viewer', 'guest')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (stream_id, user_id, role)
);
create table if not exists public.live_stream_stats (
  stream_id uuid primary key references public.live_streams(id) on delete cascade,
  peak_viewers integer not null default 0 check (peak_viewers >= 0),
  peak_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.broadcast_stats_settings enable row level security;
alter table public.live_stream_attendance enable row level security;
alter table public.live_stream_stats enable row level security;
revoke all on public.broadcast_stats_settings, public.live_stream_attendance, public.live_stream_stats from anon, authenticated;
grant all on public.broadcast_stats_settings, public.live_stream_attendance, public.live_stream_stats to service_role;
-- No policy: no browser reads or writes these. The host reads totals through broadcast_viewer_stats below.

-- A viewer arriving (or coming back after more than a minute away) is recorded once per broadcast and the number
-- watching at that moment is compared with the highest so far. An ordinary 20-second heartbeat records nothing.
-- The host is never counted. A failure here never blocks a viewer from joining.
create or replace function public.record_stream_attendance() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _host uuid; _ended timestamptz; _n integer;
begin
  begin
    if tg_op = 'UPDATE' and old.last_seen_at > now() - interval '60 seconds' then return new; end if;
    select seller_id, ended_at into _host, _ended from public.live_streams where id = new.stream_id;
    if _host is null or new.user_id = _host or _ended is not null then return new; end if;
    insert into public.live_stream_attendance (stream_id, user_id, role) values (new.stream_id, new.user_id, 'viewer')
      on conflict (stream_id, user_id, role) do update set last_seen_at = now();
    -- One arrival at a time per broadcast, so two viewers joining together are both counted.
    perform pg_advisory_xact_lock(hashtext('broadcast-peak:' || new.stream_id::text));
    select count(*) into _n from public.live_stream_presence p
     where p.stream_id = new.stream_id and p.user_id <> _host
       and (p.user_id = new.user_id or p.last_seen_at > now() - interval '60 seconds');
    insert into public.live_stream_stats (stream_id, peak_viewers, peak_at) values (new.stream_id, _n, now())
      on conflict (stream_id) do update set peak_viewers = excluded.peak_viewers, peak_at = excluded.peak_at, updated_at = now()
      where public.live_stream_stats.peak_viewers < excluded.peak_viewers;
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists record_stream_attendance on public.live_stream_presence;
create trigger record_stream_attendance after insert or update of last_seen_at on public.live_stream_presence
  for each row execute function public.record_stream_attendance();

-- A guest joining the stage is recorded once per broadcast. Stage membership itself is deleted when they leave.
create or replace function public.record_stream_guest() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _host uuid;
begin
  begin
    select seller_id into _host from public.live_streams where id = new.stream_id;
    if _host is null or new.user_id = _host then return new; end if;
    insert into public.live_stream_attendance (stream_id, user_id, role) values (new.stream_id, new.user_id, 'guest')
      on conflict (stream_id, user_id, role) do update set last_seen_at = now();
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists record_stream_guest on public.stream_collab_participants;
create trigger record_stream_guest after insert on public.stream_collab_participants
  for each row execute function public.record_stream_guest();
revoke all on function public.record_stream_attendance() from public, anon, authenticated;
revoke all on function public.record_stream_guest() from public, anon, authenticated;

-- Totals for one broadcast, for its host (or the Owner or an Admin). A broadcast that started before recording
-- began answers "not recorded": a partial count is never shown as the total.
create or replace function public.broadcast_viewer_stats(_stream_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s record; _since timestamptz; _uid uuid := auth.uid();
begin
  if _uid is null then return null; end if;
  select id, seller_id, started_at, created_at into s from public.live_streams where id = _stream_id;
  if not found then return null; end if;
  if _uid <> s.seller_id and not public.has_role(_uid, 'owner'::public.app_role) and not public.has_role(_uid, 'admin'::public.app_role) then return null; end if;
  select tracking_since into _since from public.broadcast_stats_settings;
  if _since is null or coalesce(s.started_at, s.created_at) < _since then return jsonb_build_object('recorded', false); end if;
  return jsonb_build_object('recorded', true,
    'unique_viewers', (select count(*) from public.live_stream_attendance a where a.stream_id = _stream_id and a.role = 'viewer'),
    'peak_viewers', coalesce((select peak_viewers from public.live_stream_stats t where t.stream_id = _stream_id), 0),
    'guests', (select count(*) from public.live_stream_attendance a where a.stream_id = _stream_id and a.role = 'guest'));
end $$;
revoke all on function public.broadcast_viewer_stats(uuid) from public, anon;
grant execute on function public.broadcast_viewer_stats(uuid) to authenticated;
