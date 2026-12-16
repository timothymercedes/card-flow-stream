// Provider tokens stay server-side and are never exposed to the browser.
export const PRIVATE_FLEX_TOKEN_TTL_SECONDS = 60;
// Opaque grants are only a lookup key: every media request repeats the audience check.
export const PRIVATE_FLEX_GRANT_TTL_SECONDS = 15 * 60;
export const PRIVATE_FLEX_REFRESH_AFTER_SECONDS = 10 * 60;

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

function decodeBase64UrlText(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0)));
}

function assertPrivateFlexResource(resource: URL, manifestUrl: string) {
  const manifest = new URL(manifestUrl);
  const subject = cloudflareManifestSubject(manifestUrl);
  if (resource.protocol !== 'https:' || resource.hostname !== manifest.hostname || resource.username || resource.password || resource.hash
    || !resource.pathname.startsWith(`/${subject}/`)) {
    throw new Error('Invalid private playback resource.');
  }
  return resource;
}

export function encodePrivateFlexResource(resource: URL, manifestUrl: string) {
  return base64Url(new TextEncoder().encode(assertPrivateFlexResource(resource, manifestUrl).toString()));
}

export function decodePrivateFlexResource(encoded: string, manifestUrl: string) {
  return assertPrivateFlexResource(new URL(decodeBase64UrlText(encoded)), manifestUrl);
}

export function privateFlexPlaybackUrl(manifestUrl: string, grantId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(grantId)) throw new Error('Invalid private playback grant.');
  const manifest = new URL(manifestUrl);
  return `/api/private-flex-playback?grant=${encodeURIComponent(grantId)}&u=${encodePrivateFlexResource(manifest, manifestUrl)}`;
}

export function privateFlexUpstreamUrl(logicalResource: URL, token: string) {
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error('Invalid Cloudflare playback token.');
  const url = new URL(logicalResource);
  const subject = url.pathname.split('/')[1] ?? '';
  if (!/^[a-f0-9]{32}$/i.test(subject)) throw new Error('Invalid private playback resource.');
  url.pathname = url.pathname.replace(`/${subject}/`, `/${token}/`);
  return url.toString();
}

/** Rewrite every playlist, key and segment reference through the same fresh-access boundary. */
export function rewritePrivateFlexManifest(text: string, currentResource: URL, manifestUrl: string, grantId: string) {
  const proxy = (uri: string) => {
    const logical = assertPrivateFlexResource(new URL(uri, currentResource), manifestUrl);
    return `/api/private-flex-playback?grant=${encodeURIComponent(grantId)}&u=${encodePrivateFlexResource(logical, manifestUrl)}`;
  };
  return text.split('\n').map(line => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${proxy(uri)}"`);
    return trimmed ? proxy(trimmed) : line;
  }).join('\n');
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
