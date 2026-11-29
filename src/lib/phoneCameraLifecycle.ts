export type PhonePeer = Pick<RTCPeerConnection, 'close' | 'setRemoteDescription' | 'createAnswer' | 'setLocalDescription'>;
export type PhoneChannel = { send: (message: { type: 'broadcast'; event: 'answer'; payload: { sdp?: string } }) => unknown };

export function closePhoneSession(
  session: { pc: Pick<RTCPeerConnection, 'close'>; channel: unknown } | null,
  removeChannel: (channel: any) => unknown,
) {
  if (!session) return;
  try { session.pc.close(); } catch { /* best-effort browser cleanup */ }
  try { removeChannel(session.channel); } catch { /* best-effort realtime cleanup */ }
}

export async function answerPhoneOffer(
  pc: PhonePeer,
  channel: PhoneChannel,
  sdp: string,
) {
  await pc.setRemoteDescription({ type: 'offer', sdp });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await channel.send({ type: 'broadcast', event: 'answer', payload: { sdp: answer.sdp } });
}
