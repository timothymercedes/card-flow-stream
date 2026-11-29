export const PHONE_SESSION_TTL_MS = 10 * 60 * 1000;
export const PHONE_CHANNEL_TIMEOUT_MS = 12 * 1000;
export const PHONE_DISCONNECT_GRACE_MS = 8 * 1000;
export const PHONE_REVALIDATE_MS = 30 * 1000;

export function createPhoneCameraToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isPhoneCameraToken(value: string): boolean {
  return /^[0-9a-f]{32}$/.test(value);
}

export async function phoneCameraTokenHash(token: string): Promise<string> {
  if (!isPhoneCameraToken(token)) throw new Error('Invalid phone camera token');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function phoneAuthorizationExpiry(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const result = value as { allowed?: unknown; expires_at?: unknown };
  if (result.allowed !== true || typeof result.expires_at !== 'string') return null;
  const time = Date.parse(result.expires_at);
  return Number.isFinite(time) && time > Date.now() ? result.expires_at : null;
}

export function phoneConnectionNeedsCleanup(state: RTCPeerConnectionState): boolean {
  return state === 'failed' || state === 'disconnected' || state === 'closed';
}
