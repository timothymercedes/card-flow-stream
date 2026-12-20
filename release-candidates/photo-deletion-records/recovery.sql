-- Switch-off that keeps every deletion record: pictures can be recorded again and deletions stop being written
-- through this step (the app then removes the history record as it did before). Nothing is deleted.
drop trigger if exists member_media_deletion_guard on public.member_media_history;
revoke execute on function public.delete_member_media(uuid, uuid, text, text) from service_role;
