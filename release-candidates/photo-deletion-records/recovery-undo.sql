-- Switches the protection back on after recovery.sql.
drop trigger if exists member_media_deletion_guard on public.member_media_history;
create trigger member_media_deletion_guard before insert or update of bucket, object_path on public.member_media_history
  for each row execute function public.member_media_deletion_guard();
grant execute on function public.delete_member_media(uuid, uuid, text, text) to service_role;
