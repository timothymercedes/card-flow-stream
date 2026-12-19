-- Switch-off that keeps every record: members can no longer read or change the history; nothing is deleted.
revoke select on public.member_media_history from authenticated;
revoke execute on function public.set_member_media_visibility(uuid, text) from authenticated;
revoke execute on function public.recover_member_media() from service_role;
