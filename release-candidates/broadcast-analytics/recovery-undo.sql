alter table public.live_stream_presence enable trigger record_stream_attendance;
alter table public.stream_collab_participants enable trigger record_stream_guest;
grant execute on function public.broadcast_viewer_stats(uuid) to authenticated;
