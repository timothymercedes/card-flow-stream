import { describe, expect, it, vi } from 'vitest';
import { answerPhoneOffer, closePhoneSession } from './phoneCameraLifecycle';

describe('phone camera handshake and cleanup', () => {
  it('answers the phone SDP offer and broadcasts only the answer SDP', async () => {
    const pc = { setRemoteDescription: vi.fn().mockResolvedValue(undefined), createAnswer: vi.fn().mockResolvedValue({ type: 'answer', sdp: 'answer-sdp' }), setLocalDescription: vi.fn().mockResolvedValue(undefined) };
    const channel = { send: vi.fn().mockResolvedValue(undefined) };
    await answerPhoneOffer(pc as any, channel, 'offer-sdp');
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: 'offer', sdp: 'offer-sdp' });
    expect(pc.setLocalDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'answer-sdp' });
    expect(channel.send).toHaveBeenCalledWith({ type: 'broadcast', event: 'answer', payload: { sdp: 'answer-sdp' } });
  });

  it('closes peer and channel on replacement or unmount, even if one cleanup throws', () => {
    const removeChannel = vi.fn().mockImplementation(() => { throw new Error('already gone'); });
    const session = { pc: { close: vi.fn() }, channel: { id: 'phone-channel' } };
    closePhoneSession(session, removeChannel);
    closePhoneSession(null, removeChannel);
    expect(session.pc.close).toHaveBeenCalledOnce();
    expect(removeChannel).toHaveBeenCalledOnce();
  });
});
