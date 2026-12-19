grant select on public.member_media_history to authenticated;
grant execute on function public.set_member_media_visibility(uuid, text) to authenticated;
grant execute on function public.recover_member_media() to service_role;
