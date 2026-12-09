// Starts a Flex Live room for a chat call with exactly the steps the Flex Live page uses, so the
// room, its private camera credentials and its invitations follow the same database rules.
import { supabase } from '@/integrations/supabase/client';
import { createShow } from '@/lib/liveCreate';
import { connectingStreamFields } from '@/lib/liveIngest';
import { disableProvisionedInput, invokeProvisionedInput, privateCredentialRow, publicPlaybackFields, rollbackProvisionedStream } from '@/lib/liveProvisioning';
import { cancelUnstartedStreamSafe } from '@/lib/liveCancel';
import { CALL_MAX_INVITES, callInvitees, type CallAudience } from '@/lib/chatCall';

export type CallPerson = { id: string; username: string };
export type StartedCall = { streamId: string; invited: CallPerson[]; notInvited: CallPerson[] };

export async function startChatCall(input: { hostId: string; hostUsername: string; title: string; audience: CallAudience; people: readonly CallPerson[] }): Promise<StartedCall> {
  const isPrivate = input.audience === 'private';
  const cf = await invokeProvisionedInput(supabase.functions.invoke.bind(supabase.functions) as never, input.title, isPrivate);
  const cleanup = (streamId?: string) => rollbackProvisionedStream({
    inputId: cf.live_input_id,
    ...(streamId ? { streamId } : {}),
    deleteStream: async id => { await cancelUnstartedStreamSafe((fn, args) => supabase.rpc(fn as never, args as never), id); },
    disableInput: id => disableProvisionedInput(id, supabase.functions.invoke.bind(supabase.functions) as never),
  });
  const created = await createShow(row => supabase.from('live_streams').insert(row as never), {
    seller_id: input.hostId, title: input.title, mode: 'show_off', stream_type: 'show_off', tcg_tags: [],
    is_private: isPrivate, allow_collab_requests: false, max_collab_count: CALL_MAX_INVITES, listing_type: 'auction',
    ...connectingStreamFields(), ...publicPlaybackFields(cf),
  });
  if (created.error) { await cleanup().catch(() => undefined); throw new Error(created.error.message); }
  const streamId = created.data.id;
  const credentials = await supabase.from('live_stream_credentials' as never).insert(privateCredentialRow(streamId, cf) as never).select('stream_id').single();
  if (credentials.error) { await cleanup(streamId).catch(() => undefined); throw new Error(credentials.error.message); }

  // One invitation at a time: the database decides each one (verified adult, active account).
  const invited: CallPerson[] = [], notInvited: CallPerson[] = [];
  for (const person of callInvitees(input.people, input.hostId)) {
    const { error } = await supabase.from('stream_collab_invites').insert({ stream_id: streamId, host_id: input.hostId, host_username: input.hostUsername, invitee_id: person.id, invitee_username: person.username });
    (error ? notInvited : invited).push(person);
  }
  return { streamId, invited, notInvited };
}
