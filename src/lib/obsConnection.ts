export { OBS_CONNECTION_STATES, mapObsProviderStatus, isObsIngestConnected } from '../../supabase/functions/_shared/obsStatus';
export type { ObsConnectionState } from '../../supabase/functions/_shared/obsStatus';
import type { ObsConnectionState } from '../../supabase/functions/_shared/obsStatus';

export const OBS_CONNECTION_LABELS: Record<ObsConnectionState, string> = {
  not_configured: 'Not configured',
  keys_ready: 'Keys ready / waiting for OBS',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  provider_unavailable: 'Provider unavailable',
  error: 'Error',
};

export function obsPollDelay(attempt: number, baseMs = 1_000, maxMs = 10_000) {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, baseMs * 2 ** Math.min(safeAttempt, 20));
}

export const OBS_STATUS_TIMEOUT_MS = 8_000;
export const OBS_STATUS_MAX_ATTEMPTS = 30;
