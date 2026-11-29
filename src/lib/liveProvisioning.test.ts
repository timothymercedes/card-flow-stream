import { describe, expect, it, vi } from 'vitest';
import { disableProvisionedInput, invokeProvisionedInput, parseProvisionedLiveInput, privateCredentialRow, obsCredentialRow, publicPlaybackFields, rollbackProvisionedStream } from './liveProvisioning';

const input = { live_input_id: 'a'.repeat(32), rtmps_url: 'rtmps://live.cloudflare.com:443/live/', stream_key: 'fixture-secret', hls_url: 'https://example.test/input/manifest/video.m3u8', whip_url: 'https://example.test/secret/webRTC/publish' };
describe('live input provisioning and compensation', () => {
  it('validates the complete provider response without exposing credentials', () => {
    expect(parseProvisionedLiveInput(input)).toEqual(input);
    for (const key of Object.keys(input)) {
      const invalid = { ...input, [key]: '' } as Record<string, unknown>;
      expect(() => parseProvisionedLiveInput(invalid), key).toThrow();
    }
    expect(() => parseProvisionedLiveInput({ ...input, live_input_id: 'not-an-input' })).toThrow();
    expect(() => parseProvisionedLiveInput({ ...input, whip_url: 'https://example.test/not-whip' })).toThrow();
  });
  it('keeps WHIP and RTMPS in private credentials and only HLS public', () => {
    expect(publicPlaybackFields(input)).toEqual({ cf_playback_hls: input.hls_url });
    expect(privateCredentialRow('stream-1', input)).toMatchObject({ stream_id: 'stream-1', cf_whip_url: input.whip_url });
    expect(publicPlaybackFields(input)).not.toHaveProperty('cf_whip_url');
    expect(publicPlaybackFields(input)).not.toHaveProperty('cf_stream_key');
  });
  it('keeps OBS profile WHIP private without activating competing browser publishing', () => {
    const profile = { ...privateCredentialRow('', input) };
    const row = obsCredentialRow('obs-room', profile);
    expect(row.cf_whip_url === null).toBe(true);
    expect(row.cf_stream_key === input.stream_key).toBe(true);
    expect(profile.cf_whip_url === input.whip_url).toBe(true);
  });
  it('checks provision invocation errors and malformed payloads', async () => {
    await expect(invokeProvisionedInput(async () => ({ error: { message: 'denied' } }), 'title')).rejects.toThrow('Could not set up');
    await expect(invokeProvisionedInput(async () => ({ data: {} }), 'title')).rejects.toThrow('incomplete');
  });
  it('passes the private flag and surfaces the provider setup blocker', async () => {
    const invoke = vi.fn(async (_name: string, options: { body: { meta_name: string; is_private: boolean } }) => ({ data: input }));
    await expect(invokeProvisionedInput(invoke, 'Private room', true)).resolves.toEqual(input);
    expect(invoke).toHaveBeenCalledWith('create-stream-input', { body: { meta_name: 'Private room', is_private: true } });
    const blocker = 'Private Flex is unavailable until Cloudflare Stream signed playback is configured. No private input was created.';
    await expect(invokeProvisionedInput(async () => ({ error: { message: 'HTTP 503', context: { json: async () => ({ error: blocker }) } } }), 'Private room', true)).rejects.toThrow('Private Flex is unavailable');
  });
  it('requires explicit provider disable confirmation', async () => {
    await expect(disableProvisionedInput(input.live_input_id, async () => ({ data: { disabled: true } }))).resolves.toBeUndefined();
    await expect(disableProvisionedInput(input.live_input_id, async () => ({ data: { disabled: false } }))).rejects.toThrow('Cleanup');
    await expect(disableProvisionedInput(input.live_input_id, async () => ({ error: { message: 'unavailable' } }))).rejects.toThrow('Cleanup');
  });
  it('deletes the partial stream before disabling an orphaned input', async () => {
    const calls: string[] = [];
    await rollbackProvisionedStream({ inputId: 'new-input', streamId: 'partial-stream', deleteStream: async id => { calls.push(`delete:${id}`); }, disableInput: async id => { calls.push(`disable:${id}`); } });
    expect(calls).toEqual(['delete:partial-stream', 'disable:new-input']);
  });
  it('attempts both cleanup steps and reports partial cleanup failure', async () => {
    const disableInput = vi.fn(async () => { throw new Error('provider unavailable'); });
    await expect(rollbackProvisionedStream({ inputId: 'new-input', streamId: 'partial-stream', deleteStream: async () => { throw new Error('delete denied'); }, disableInput })).rejects.toThrow('stream row and provider input');
    expect(disableInput).toHaveBeenCalledWith('new-input');
  });
  it('never forwards publishing material from transport or provider error bodies', async () => {
    const error = { message: input.whip_url, context: { json: async () => ({ error: input.stream_key }) } };
    const failure = await invokeProvisionedInput(async () => ({ error }), 'fixture').catch(value => value);
    expect(failure.message.includes(input.whip_url)).toBe(false);
    expect(failure.message.includes(input.stream_key)).toBe(false);
  });
});
