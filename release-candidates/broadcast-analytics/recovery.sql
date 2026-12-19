-- Production switch-off. Keeps every record: recording stops and hosts can no longer read the totals.
alter table public.live_stream_presence disable trigger record_stream_attendance;
alter table public.stream_collab_participants disable trigger record_stream_guest;
revoke execute on function public.broadcast_viewer_stats(uuid) from authenticated;
