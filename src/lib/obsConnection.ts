export { OBS_CONNECTION_STATES, mapObsProviderStatus, isObsIngestConnected } from '../../supabase/functions/_shared/obsStatus';
export type { ObsConnectionState } from '../../supabase/functions/_shared/obsStatus';
import type { ObsConnectionState } from '../../supabase/functions/_shared/obsStatus';

export const OBS_CONNECTION_LABELS: Record<ObsConnectionState, string> = {
  not_configured: 'Not configured',
  keys_ready: 'Keys ready / waiting for OBS',
  connecting: 'Connecting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  provider_unavailable: 'Provider unavailable',
  error: 'Error',
};

export function obsPollDelay(attempt: number, baseMs = 1_000, maxMs = 10_000) {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(maxMs, baseMs * 2 ** Math.min(safeAttempt, 20));
}

export const OBS_STATUS_TIMEOUT_MS = 8_000;
export const OBS_STATUS_MAX_ATTEMPTS = 30;

/** Trust only the authenticated endpoint's explicit expected-input confirmation. */
export function parseObsStatusResponse(value: unknown, expectedInputId: string): { state: ObsConnectionState; retryAfterMs?: number } {
  if (!value || typeof value !== 'object') return { state: 'provider_unavailable' };
  const row = value as Record<string, unknown>;
  if (row['inputId'] !== expectedInputId) return { state: 'error' };
  const status = row['status'];
  const state: ObsConnectionState = status === 'connected'
    ? row['isInput'] === true ? 'connected' : 'provider_unavailable'
    : typeof status === 'string' && Object.prototype.hasOwnProperty.call(OBS_CONNECTION_LABELS, status)
      ? status as ObsConnectionState : 'provider_unavailable';
  const hint = row['retryAfterMs'];
  return { state, ...(typeof hint === 'number' && Number.isFinite(hint) && hint > 0
    ? { retryAfterMs: Math.min(30_000, Math.max(1_000, hint)) } : {}) };
}
