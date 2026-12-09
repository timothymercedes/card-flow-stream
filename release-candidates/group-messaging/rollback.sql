-- REHEARSAL ONLY. Refuses to run once any group exists: use recovery.sql, which keeps every record.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_groups) THEN RAISE EXCEPTION 'Groups exist: use recovery.sql, never this file'; END IF;
END $$;
ALTER PUBLICATION supabase_realtime DROP TABLE public.chat_group_messages, public.chat_group_members, public.chat_group_reactions;
DROP FUNCTION public.chat_group_inbox(), public.set_chat_group_member_limit(integer), public.mark_chat_group_read(uuid),
  public.set_chat_group_prefs(uuid, boolean, boolean), public.react_chat_group_message(uuid, text, boolean),
  public.pin_chat_group_message(uuid, boolean), public.delete_chat_group_message(uuid), public.edit_chat_group_message(uuid, text),
  public.send_chat_group_message(uuid, text, uuid, jsonb), public.update_chat_group(uuid, text, text),
  public.transfer_chat_group_ownership(uuid, uuid), public.set_chat_group_role(uuid, uuid, text),
  public.remove_chat_group_member(uuid, uuid), public.leave_chat_group(uuid), public.answer_chat_group_invite(uuid, boolean),
  public.invite_to_chat_group(uuid, uuid), public.create_chat_group(text, text, uuid[]), public._chat_group_note(uuid, uuid, text),
  public._chat_group_role(uuid, uuid), public._chat_group_invite(uuid, text, uuid, text, uuid),
  public._chat_group_invite_block(uuid, uuid), public._chat_group_actor();
DROP TABLE public.chat_group_message_history, public.chat_group_reactions, public.chat_group_messages, public.chat_group_members,
  public.chat_groups, public.chat_group_privacy, public.chat_group_config;
DROP FUNCTION public.chat_group_my_status(uuid);
