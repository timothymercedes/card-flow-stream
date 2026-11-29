import { describe, expect, it } from 'vitest';
import { isObsIngestConnected, mapObsProviderStatus, obsPollDelay } from './obsConnection';

const withState = (state: string, isInput?: boolean) => ({ status: { current: { state, ...(isInput === undefined ? {} : { isInput }) } } });
describe('OBS provider connection mapping', () => {
  it('accepts connected and reconnected only with explicit input ingest', () => {
    for (const state of ['connected', 'reconnected']) {
      expect(mapObsProviderStatus(withState(state, true))).toBe('connected');
      expect(isObsIngestConnected(withState(state, true))).toBe(true);
      expect(mapObsProviderStatus(withState(state, false))).toBe('keys_ready');
      expect(mapObsProviderStatus(withState(state))).toBe('keys_ready');
      expect(isObsIngestConnected(withState(state))).toBe(false);
    }
  });
  it('does not mistake ready or accepted configuration for a broadcast', () => {
    expect(mapObsProviderStatus(withState('ready', true))).toBe('keys_ready');
    expect(mapObsProviderStatus(withState('new_configuration_accepted', true))).toBe('keys_ready');
  });
  it('maps reconnect, disconnect and failure states explicitly', () => {
    expect(mapObsProviderStatus(withState('reconnecting'))).toBe('reconnecting');
    expect(mapObsProviderStatus(withState('client_disconnect'))).toBe('disconnected');
    expect(mapObsProviderStatus(withState('ttl_exceeded'))).toBe('disconnected');
    expect(mapObsProviderStatus(withState('failed_to_connect'))).toBe('error');
    expect(mapObsProviderStatus(withState('failed_to_reconnect'))).toBe('error');
  });
  it('fails closed for unknown and malformed provider responses', () => {
    for (const payload of [null, {}, { result: {} }, withState('invented', true), withState('connected', true).status.current.state.replace('connected', 'unknown')]) {
      expect(isObsIngestConnected(payload)).toBe(false);
    }
    expect(mapObsProviderStatus(withState('unknown'))).toBe('provider_unavailable');
  });
  it('bounds exponential retry backoff', () => {
    expect(obsPollDelay(0)).toBe(1000);
    expect(obsPollDelay(1)).toBe(2000);
    expect(obsPollDelay(4)).toBe(10000);
    expect(obsPollDelay(30)).toBe(10000);
    expect(obsPollDelay(-4)).toBe(1000);
  });
});
