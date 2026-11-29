import { describe, it, expect, vi, afterEach } from 'vitest';
import { ownerObsProfile, checkedObsDefaultsSave, checkedObsActivation, boundedObsProbe, obsRotationAvailable, type ObsProfile, type ObsActivationSnapshot } from './obsLifecycle';
const profile: ObsProfile = { user_id: 'owner', cf_live_input_id: 'expected', cf_rtmps_url: null, cf_stream_key: null, cf_playback_hls: null, cf_whip_url: null, default_title: 'Before', default_category: null, default_tcg_tags: [], default_stream_type: 'auction', preferred_method: 'obs' };
const snapshot = (): ObsActivationSnapshot => ({ sellerId: 'owner', inputId: 'expected', browserPublishing: false, status: 'scheduled' });
const connected = { inputId: 'expected', status: 'connected', isInput: true };
afterEach(() => vi.useRealTimers());
describe('owner settings and confirmed readback', () => {
  it.each([null, 'other', 'admin'])('rejects another profile for %s', viewer => { expect(ownerObsProfile(viewer, profile)).toBeNull(); });
  it('does not write if initial owner read fails', async () => {
    const write = vi.fn(async () => ({}));
    await expect(checkedObsDefaultsSave('other', { default_title: 'After' }, { write, read: async () => profile })).rejects.toThrow('could not be confirmed');
    expect(write).not.toHaveBeenCalled();
  });
  it('returns only the separately read saved values after a checked write', async () => {
    let saved = profile;
    const read = vi.fn(async () => saved);
    const result = await checkedObsDefaultsSave('owner', { default_title: 'After' }, { read, write: async () => { saved = { ...profile, default_title: 'After' }; return {}; } });
    expect(result.default_title).toBe('After'); expect(read).toHaveBeenCalledTimes(2);
  });
  it('write failure never reports saved settings or forwards the error detail', async () => {
    const read = vi.fn(async () => profile);
    const result = await checkedObsDefaultsSave('owner', { default_title: 'After' }, { read, write: async () => ({ error: 'fixture-private-detail' }) }).catch(error => error);
    expect(result.message.includes('fixture-private-detail')).toBe(false);
    expect(read).toHaveBeenCalledTimes(1); expect(profile.default_title).toBe('Before');
  });
  it.each(['unchanged', 'other-owner', 'exception'])('readback failure %s is never accepted as saved', async failure => {
    let reads = 0;
    await expect(checkedObsDefaultsSave('owner', { default_title: 'After' }, { write: async () => ({}), read: async () => {
      reads += 1; if (reads === 1) return profile;
      if (failure === 'exception') throw new Error('fixture-detail');
      return failure === 'other-owner' ? { ...profile, user_id: 'other', default_title: 'After' } : profile;
    } })).rejects.toThrow('could not be confirmed');
  });
});
describe('server-owned OBS activation', () => {
  it('rechecks owner/input and provider before the conditional activation write', async () => {
    const calls: string[] = [];
    const result = await checkedObsActivation('owner', 'expected', { read: async () => { calls.push('read'); return snapshot(); }, probe: async () => { calls.push('probe'); return connected; }, activate: async status => { calls.push(status); return true; } });
    expect(result.activated).toBe(true); expect(calls).toEqual(['read', 'probe', 'read', 'scheduled']);
  });
  it.each(['owner', 'input', 'browser', 'ended'])('denies %s mismatch before provider/write', async mismatch => {
    const row = snapshot(); if (mismatch === 'owner') row.sellerId = 'other'; if (mismatch === 'input') row.inputId = 'other'; if (mismatch === 'browser') row.browserPublishing = true; if (mismatch === 'ended') row.status = 'ended';
    const probe = vi.fn(async () => connected), activate = vi.fn(async () => true);
    await expect(checkedObsActivation('owner', 'expected', { read: async () => row, probe, activate })).rejects.toThrow('could not be confirmed');
    expect(probe).not.toHaveBeenCalled(); expect(activate).not.toHaveBeenCalled();
  });
  it.each([null, { inputId: 'expected', status: 'provider_unavailable', isInput: false }, { inputId: 'expected', status: 'connected', isInput: false }, { inputId: 'wrong', status: 'connected', isInput: true }, { inputId: 'expected', status: 'invented', isInput: true }])('does not activate from an unavailable/invalid reply', async payload => {
    const activate = vi.fn(async () => true);
    await expect(checkedObsActivation('owner', 'expected', { read: async () => snapshot(), probe: async () => payload, activate })).rejects.toThrow('could not be confirmed');
    expect(activate).not.toHaveBeenCalled();
  });
  it('denies a changed binding after the provider probe', async () => {
    let reads = 0; const activate = vi.fn(async () => true);
    await expect(checkedObsActivation('owner', 'expected', { read: async () => (++reads === 1 ? snapshot() : { ...snapshot(), inputId: 'changed' }), probe: async () => connected, activate })).rejects.toThrow('could not be confirmed');
    expect(activate).not.toHaveBeenCalled();
  });
  it('does not report LIVE when conditional activation/readback fails', async () => {
    await expect(checkedObsActivation('owner', 'expected', { read: async () => snapshot(), probe: async () => connected, activate: async () => false })).rejects.toThrow('could not be confirmed');
  });
  it('preserves the existing stream start time during confirmed OBS resume', async () => {
    const activate = vi.fn(async () => true);
    await checkedObsActivation('owner', 'expected', { read: async () => ({ ...snapshot(), status: 'paused', startedAt: '2026-11-29T14:00:00Z' }), probe: async () => connected, activate });
    expect(activate).toHaveBeenCalledWith('paused', '2026-11-29T14:00:00Z');
  });
});
describe('bounded stale-safe polling and disabled rotation', () => {
  it('ignores a delayed response after account/input/run invalidation', async () => {
    let current = true, resolve: ((value: unknown) => void) | undefined;
    const pending = boundedObsProbe(() => new Promise(r => { resolve = r; }), () => current);
    current = false; resolve?.(connected); expect(await pending).toBeNull();
  });
  it('times out without accepting the eventual connected response', async () => {
    vi.useFakeTimers(); let resolve: ((value: unknown) => void) | undefined;
    const pending = boundedObsProbe(() => new Promise(r => { resolve = r; }), () => true);
    await vi.advanceTimersByTimeAsync(8000); expect(await pending).toBeNull();
    resolve?.(connected); expect(vi.getTimerCount()).toBe(0);
  });
  it('transport/provider exceptions never become connected and never leak detail', async () => {
    expect(await boundedObsProbe(async () => { throw new Error('fixture-private-detail'); }, () => true)).toBeNull();
  });
  it('does not offer a simulated rotation', () => { expect(obsRotationAvailable()).toBe(false); });
});
