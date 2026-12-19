-- Rehearsal only. Refuses while records exist; on the shared database use recovery.sql, which keeps them.
do $$ begin if (select count(*) from public.member_media_history) > 0 then raise exception 'member_media_history holds records; use recovery.sql'; end if; end $$;
drop function if exists public.recover_member_media();
drop function if exists public.set_member_media_visibility(uuid, text);
drop table if exists public.member_media_history;
