import { describe, expect, it, vi } from 'vitest';
import { mergePublicStreamUpdate, PRIVATE_STREAM_CREDENTIAL_KEYS, PUBLIC_LIVE_STREAM_COLUMNS, readOwnerStreamCredentials, stripPublishingCredentials } from './liveStreamAccess';

describe('public live stream credential boundary', () => {
  it('keeps WHIP and ingest secrets out of the public projection', () => {
    for (const key of PRIVATE_STREAM_CREDENTIAL_KEYS) expect(PUBLIC_LIVE_STREAM_COLUMNS.split(',')).not.toContain(key);
  });

  it('preserves privately loaded owner credentials across public realtime updates', () => {
    const previous = { id: 'stream-1', cf_playback_hls: 'old-hls', cf_whip_url: 'owner-secret', cf_live_input_id: 'private-input' };
    const merged = mergePublicStreamUpdate(previous, { id: 'stream-1', cf_playback_hls: 'new-hls', status: 'live', cf_whip_url: null });
    expect(merged).toMatchObject({ cf_playback_hls: 'new-hls', status: 'live', cf_whip_url: 'owner-secret', cf_live_input_id: 'private-input' });
  });

  it('strips credential fields from realtime rows for viewers without owner credentials', () => {
    const merged = mergePublicStreamUpdate(
      { id: 'stream-1', status: 'scheduled' },
      { id: 'stream-1', status: 'live', cf_whip_url: 'public-leak', cf_rtmps_url: 'rtmps-leak', cf_stream_key: 'key-leak', cf_live_input_id: 'input-leak' },
    );
    expect(merged).toMatchObject({ id: 'stream-1', status: 'live' });
    for (const key of PRIVATE_STREAM_CREDENTIAL_KEYS) expect(merged).not.toHaveProperty(key);
  });
  it.each([null, 'viewer', 'unrelated-seller', 'admin', 'platform-owner'])('does not request another owner publishing credentials for %s', async viewer => {
    const read = vi.fn(async () => ({ ready: true }));
    expect(await readOwnerStreamCredentials(viewer, 'seller', read)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
  it('allows the verified matching seller only', async () => {
    const read = vi.fn(async () => ({ ready: true }));
    expect(await readOwnerStreamCredentials('seller', 'seller', read)).toEqual({ ready: true });
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('discards delayed owner credentials after logout/account or room changes', async () => {
    let current = true;
    let resolveRead: (() => void) | undefined;
    const waiting = new Promise<void>(resolve => { resolveRead = resolve; });
    const result = readOwnerStreamCredentials('seller', 'seller', async () => { await waiting; return { ready: true }; }, () => current);
    current = false;
    resolveRead?.();
    expect(await result).toBeNull();
  });
  it('keeps public HLS while clearing an outgoing owner session', () => {
    const row = stripPublishingCredentials({ id: 'fixture', cf_whip_url: 'fixture-private', cf_playback_hls: 'fixture-playback' });
    expect(row.cf_playback_hls).toBe('fixture-playback');
    expect(Object.keys(row).includes('cf_whip_url')).toBe(false);
  });
});
