export const OBS_CONNECTION_STATES = [
  'not_configured', 'keys_ready', 'connecting', 'connected', 'reconnecting',
  'disconnected', 'provider_unavailable', 'error',
] as const;
export type ObsConnectionState = typeof OBS_CONNECTION_STATES[number];

/** Only explicit connected/reconnected + isInput proves ingest. */
export function mapObsProviderStatus(payload: unknown): ObsConnectionState {
  if (!payload || typeof payload !== 'object') return 'provider_unavailable';
  const root = payload as Record<string, unknown>;
  const status = root.status && typeof root.status === 'object' ? root.status as Record<string, unknown> : root;
  const current = status.current && typeof status.current === 'object' ? status.current as Record<string, unknown> : status;
  const state = typeof current.state === 'string' ? current.state : typeof root.state === 'string' ? root.state : '';
  if (state === 'connected' || state === 'reconnected') return current.isInput === true ? 'connected' : 'keys_ready';
  if (state === 'reconnecting') return 'reconnecting';
  if (state === 'client_disconnect' || state === 'ttl_exceeded') return 'disconnected';
  if (state === 'failed_to_connect' || state === 'failed_to_reconnect') return 'error';
  if (state === 'ready' || state === 'new_configuration_accepted') return 'keys_ready';
  return 'provider_unavailable';
}

export function isObsIngestConnected(payload: unknown) {
  return mapObsProviderStatus(payload) === 'connected';
}

/** True only when the provider's own record says this user created the input (set server-side at creation, never by the browser). */
export function providerInputBelongsTo(result: unknown, userId: string): boolean {
  if (!userId || !result || typeof result !== 'object') return false;
  const meta = (result as { meta?: unknown }).meta;
  if (!meta || typeof meta !== 'object') return false;
  return (meta as { pullbid_user_id?: unknown }).pullbid_user_id === userId;
}
