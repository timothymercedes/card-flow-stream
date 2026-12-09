-- Reopens Group Messaging after recovery.sql, with every record as it was left.
GRANT SELECT ON public.chat_group_config, public.chat_groups, public.chat_group_members, public.chat_group_messages,
  public.chat_group_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.chat_group_privacy TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_group_my_status(uuid), public.create_chat_group(text, text, uuid[]),
  public.invite_to_chat_group(uuid, uuid), public.answer_chat_group_invite(uuid, boolean), public.leave_chat_group(uuid),
  public.remove_chat_group_member(uuid, uuid), public.set_chat_group_role(uuid, uuid, text),
  public.transfer_chat_group_ownership(uuid, uuid), public.update_chat_group(uuid, text, text),
  public.send_chat_group_message(uuid, text, uuid, jsonb), public.edit_chat_group_message(uuid, text),
  public.delete_chat_group_message(uuid), public.pin_chat_group_message(uuid, boolean),
  public.react_chat_group_message(uuid, text, boolean), public.set_chat_group_prefs(uuid, boolean, boolean),
  public.mark_chat_group_read(uuid), public.set_chat_group_member_limit(integer), public.chat_group_inbox() TO authenticated;
