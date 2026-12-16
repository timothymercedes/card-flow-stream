import { canAuthorizePrivateFlexPlayback } from './privateFlexPlayback';

export type PrivateFlexStream = {
  id: string;
  seller_id: string;
  is_private: boolean | null;
  mode: string | null;
  stream_type: string | null;
  status: string | null;
  is_active: boolean | null;
  cf_playback_hls: string | null;
};

/** One authoritative audience check shared by grant issuance and every media request. */
export async function requirePrivateFlexPlaybackAccess({ supabase, userId, streamId }: {
  supabase: any;
  userId: string;
  streamId: string;
}): Promise<PrivateFlexStream> {
  if (!userId) throw new Error('Sign in to watch this private Flex.');
  const [streamResult, deactivationResult, suspensionResult] = await Promise.all([
    supabase.from('live_streams')
      .select('id,seller_id,is_private,mode,stream_type,status,is_active,cf_playback_hls')
      .eq('id', streamId).maybeSingle(),
    supabase.from('account_deactivations').select('user_id').eq('user_id', userId).maybeSingle(),
    supabase.rpc('is_user_suspended', { _user_id: userId }),
  ]);
  // An unreadable suspension answer refuses playback: a suspended account must never keep watching by default.
  if (streamResult.error || deactivationResult.error || suspensionResult.error) throw new Error('Private playback authorization is temporarily unavailable.');
  if (deactivationResult.data || suspensionResult.data !== false) throw new Error('Private playback is no longer authorized.');
  const stream = streamResult.data;
  if (!stream) throw new Error('This private Flex is unavailable.');

  let acceptedParticipant = false;
  if (stream.seller_id !== userId) {
    const [participant, invite, request] = await Promise.all([
      supabase.from('stream_collab_participants').select('id').eq('stream_id', streamId).eq('user_id', userId).maybeSingle(),
      supabase.from('stream_collab_invites').select('id').eq('stream_id', streamId).eq('host_id', stream.seller_id).eq('invitee_id', userId).eq('status', 'accepted').limit(1),
      supabase.from('stream_collab_join_requests').select('id').eq('stream_id', streamId).eq('host_id', stream.seller_id).eq('requester_id', userId).eq('status', 'accepted').limit(1),
    ]);
    if (participant.error || invite.error || request.error) throw new Error('Private playback authorization is temporarily unavailable.');
    acceptedParticipant = !!participant.data && ((invite.data?.length ?? 0) > 0 || (request.data?.length ?? 0) > 0);
  }
  if (!canAuthorizePrivateFlexPlayback({
    userId,
    hostId: stream.seller_id,
    acceptedParticipant,
    isPrivate: stream.is_private === true,
    mode: stream.mode ?? '',
    streamType: stream.stream_type ?? '',
    status: stream.status ?? '',
    isActive: stream.is_active === true,
  })) throw new Error('Private playback is available only to the host and accepted participants.');
  if (!stream.cf_playback_hls) throw new Error('Private playback is not ready yet.');
  return stream as PrivateFlexStream;
}
