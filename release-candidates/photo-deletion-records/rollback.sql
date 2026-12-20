-- Rehearsal only. Refuses while deletion records exist; on the shared database use recovery.sql, which keeps them.
do $$ begin if (select count(*) from public.member_media_deletions) > 0 then raise exception 'member_media_deletions holds records; use recovery.sql'; end if; end $$;
drop trigger if exists member_media_deletion_guard on public.member_media_history;
drop function if exists public.delete_member_media(uuid, uuid, text, text);
drop function if exists public.member_media_deletion_guard();
drop table if exists public.member_media_deletions;
