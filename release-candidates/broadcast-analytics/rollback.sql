-- Rehearsal only. Refuses while records exist; on the shared database use recovery.sql, which keeps them.
do $$ begin if (select count(*) from public.live_stream_attendance) + (select count(*) from public.live_stream_stats) > 0 then raise exception 'viewer statistics hold records; use recovery.sql'; end if; end $$;
drop trigger if exists record_stream_attendance on public.live_stream_presence;
drop trigger if exists record_stream_guest on public.stream_collab_participants;
drop function if exists public.broadcast_viewer_stats(uuid);
drop function if exists public.record_stream_attendance();
drop function if exists public.record_stream_guest();
drop table if exists public.live_stream_stats;
drop table if exists public.live_stream_attendance;
drop table if exists public.broadcast_stats_settings;
