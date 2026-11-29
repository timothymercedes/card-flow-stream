import { describe, expect, it } from 'vitest';
import { mergePublicStreamUpdate, PRIVATE_STREAM_CREDENTIAL_KEYS, PUBLIC_LIVE_STREAM_COLUMNS } from './liveStreamAccess';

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
});
