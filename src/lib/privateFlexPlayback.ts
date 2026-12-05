// One minute: a removed participant's already-issued link dies within 60s and cannot be renewed.
export const PRIVATE_FLEX_TOKEN_TTL_SECONDS = 60;
// Renew 20s before expiry so the next link is ready while the current one still works.
export const PRIVATE_FLEX_REFRESH_AFTER_SECONDS = PRIVATE_FLEX_TOKEN_TTL_SECONDS - 20;

export type PrivateFlexAudience = {
  userId: string;
  hostId: string;
  acceptedParticipant: boolean;
  isPrivate: boolean;
  mode: string;
  streamType: string;
  status: string;
  isActive: boolean;
};

export function canAuthorizePrivateFlexPlayback(access: PrivateFlexAudience) {
  return !!access.userId && access.isPrivate && access.mode === 'show_off' && access.streamType === 'show_off'
    && access.status === 'live' && access.isActive
    && (access.userId === access.hostId || access.acceptedParticipant);
}

function base64Url(value: ArrayBuffer | Uint8Array) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function jsonPart(value: unknown) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeJwk(encoded: string): JsonWebKey {
  const normalized = encoded.trim().replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const jwk = JSON.parse(atob(padded)) as JsonWebKey;
  if (jwk.kty !== 'RSA' || !jwk.n || !jwk.e || !jwk.d) throw new Error('Invalid Cloudflare Stream signing key.');
  return jwk;
}

export async function signCloudflarePlaybackToken({ subject, keyId, encodedJwk, nowSeconds, ttlSeconds = PRIVATE_FLEX_TOKEN_TTL_SECONDS }: {
  subject: string;
  keyId: string;
  encodedJwk: string;
  nowSeconds: number;
  ttlSeconds?: number;
}) {
  if (!/^[a-f0-9]{32}$/i.test(subject)) throw new Error('Invalid Cloudflare playback subject.');
  if (!keyId.trim() || !Number.isInteger(nowSeconds) || !Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > PRIVATE_FLEX_TOKEN_TTL_SECONDS) {
    throw new Error('Invalid Cloudflare playback token settings.');
  }
  const header = { alg: 'RS256', kid: keyId };
  const payload = { sub: subject, kid: keyId, exp: nowSeconds + ttlSeconds, nbf: nowSeconds - 15 };
  const unsigned = `${jsonPart(header)}.${jsonPart(payload)}`;
  const key = await crypto.subtle.importKey('jwk', decodeJwk(encodedJwk), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, new TextEncoder().encode(unsigned));
  return { token: `${unsigned}.${base64Url(signature)}`, expiresAtSeconds: payload.exp };
}

export function cloudflareManifestSubject(manifestUrl: string) {
  const url = new URL(manifestUrl);
  const match = url.pathname.match(/^\/([a-f0-9]{32})\/manifest\/video\.m3u8$/i);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.cloudflarestream.com') || !match?.[1] || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid Cloudflare playback manifest.');
  }
  return match[1];
}

/** Cloudflare signed HLS URLs replace the input/video ID path segment with the complete token. */
export function signedCloudflareManifestUrl(manifestUrl: string, token: string) {
  const subject = cloudflareManifestSubject(manifestUrl);
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error('Invalid Cloudflare playback token.');
  const url = new URL(manifestUrl);
  url.pathname = url.pathname.replace(`/${subject}/`, `/${token}/`);
  return url.toString();
}

/** Fixture verifier for local manifest tests; production verification is performed by Cloudflare. */
export async function verifyCloudflarePlaybackToken({ token, publicJwk, expectedSubject, expectedKeyId, nowSeconds }: {
  token: string;
  publicJwk: JsonWebKey;
  expectedSubject: string;
  expectedKeyId: string;
  nowSeconds: number;
}) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const decode = (part: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
  const header = decode(parts[0]!) as { alg?: string; kid?: string };
  const payload = decode(parts[1]!) as { sub?: string; kid?: string; exp?: number; nbf?: number };
  if (header.alg !== 'RS256' || header.kid !== expectedKeyId || payload.kid !== expectedKeyId || payload.sub !== expectedSubject) throw new Error('Wrong token audience');
  if (!Number.isInteger(payload.exp) || payload.exp! <= nowSeconds || !Number.isInteger(payload.nbf) || payload.nbf! > nowSeconds) throw new Error('Expired token');
  const key = await crypto.subtle.importKey('jwk', publicJwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(atob(parts[2]!.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const valid = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error('Invalid signature');
  return payload;
}
