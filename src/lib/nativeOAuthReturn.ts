/**
 * Browser sign-in for the phone apps: the app opens Google/Apple in the system browser and the browser hands the
 * finished session back to the app. The session is sealed to a one-time key only this app install holds, so a link
 * forged or intercepted on the way back cannot sign anyone in.
 *
 * Flow: app creates a key pair, keeps the private half, and sends the public half in the return address
 * (/auth/callback?k=...). The return page seals the session to that key and reopens the app. The app opens the
 * seal with its private half. A return that arrives without a pending request from this app is ignored.
 */
export const NATIVE_OAUTH_STATE_KEY = "pullbidlive.nativeOAuthState";
export const NATIVE_OAUTH_TTL_MS = 10 * 60 * 1000;
export const APP_SCHEME = "pullbidlive";
export const ANDROID_PACKAGE = "com.pullbidlive.app";

export type SessionTokens = { access_token: string; refresh_token: string };
export type PendingNativeOAuth = { provider: "google" | "apple"; returnTo: string; ts: number; k: string; privateJwk: JsonWebKey };

const EC = { name: "ECDH", namedCurve: "P-256" } as const;

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function aesKey(privateKey: CryptoKey, publicRaw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const publicKey = await crypto.subtle.importKey("raw", publicRaw, EC, false, []);
  return crypto.subtle.deriveKey({ name: "ECDH", public: publicKey }, privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** The app's one-time key pair for a single sign-in attempt. */
export async function createReturnKey(): Promise<{ k: string; privateJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey(EC, true, ["deriveKey"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { k: toB64Url(raw), privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey) };
}

/** Return page: seal the session so that only the app that asked for it can read it. */
export async function sealTokens(k: string, tokens: SessionTokens): Promise<{ e: string; p: string }> {
  const pair = await crypto.subtle.generateKey(EC, true, ["deriveKey"]);
  const key = await aesKey(pair.privateKey, fromB64Url(k));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(tokens))));
  const packed = new Uint8Array(iv.length + sealed.length);
  packed.set(iv, 0);
  packed.set(sealed, iv.length);
  return { e: toB64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), p: toB64Url(packed) };
}

/** App: open a sealed session. Throws when it was not sealed for this app's pending request. */
export async function openTokens(privateJwk: JsonWebKey, e: string, p: string): Promise<SessionTokens> {
  const privateKey = await crypto.subtle.importKey("jwk", privateJwk, EC, false, ["deriveKey"]);
  const key = await aesKey(privateKey, fromB64Url(e));
  const packed = fromB64Url(p);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: packed.slice(0, 12) }, key, packed.slice(12));
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as Partial<SessionTokens>;
  if (typeof parsed.access_token !== "string" || typeof parsed.refresh_token !== "string") throw new Error("Sealed session is incomplete");
  return { access_token: parsed.access_token, refresh_token: parsed.refresh_token };
}

/** The address the browser is sent back to after Google/Apple; it carries only the public half of the key. */
export function browserReturnAddress(origin: string, k: string): string {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("k", k);
  return url.toString();
}

/**
 * The link that reopens the app from the browser. On Android it names our app package, so no other app can
 * receive it; elsewhere it is the app's own link scheme.
 */
export function appReturnLink(platform: "android" | "ios" | "other", params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  if (platform === "android") return `intent://auth/callback?${query}#Intent;scheme=${APP_SCHEME};package=${ANDROID_PACKAGE};end`;
  return `${APP_SCHEME}://auth/callback?${query}`;
}

export function browserPlatform(userAgent: string): "android" | "ios" | "other" {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  return "other";
}

export function readPendingNativeOAuth(storage: Pick<Storage, "getItem">, now: number = Date.now()): PendingNativeOAuth | null {
  try {
    const parsed = JSON.parse(storage.getItem(NATIVE_OAUTH_STATE_KEY) || "null") as Partial<PendingNativeOAuth> | null;
    if (!parsed || typeof parsed.k !== "string" || !parsed.privateJwk || typeof parsed.ts !== "number") return null;
    if (now - parsed.ts > NATIVE_OAUTH_TTL_MS || now < parsed.ts - 60_000) return null;
    return { provider: parsed.provider === "apple" ? "apple" : "google", returnTo: typeof parsed.returnTo === "string" ? parsed.returnTo : "/", ts: parsed.ts, k: parsed.k, privateJwk: parsed.privateJwk };
  } catch {
    return null;
  }
}

export type NativeReturnOutcome =
  | { status: "signed-in"; tokens: SessionTokens; returnTo: string }
  | { status: "ignored"; reason: "no-pending-request" | "wrong-request" | "no-session" | "unreadable" }
  | { status: "failed"; message: string; returnTo: string };

/**
 * App: decide what a returned sign-in link means. Only a return that matches this app's own pending request
 * (same one-time key, still fresh) can produce a session.
 */
export async function resolveNativeReturn(params: URLSearchParams, pending: PendingNativeOAuth | null): Promise<NativeReturnOutcome> {
  if (!pending) return { status: "ignored", reason: "no-pending-request" };
  const error = params.get("error_description") || params.get("error");
  if (error) return { status: "failed", message: error.slice(0, 200), returnTo: pending.returnTo };
  const e = params.get("e");
  const p = params.get("p");
  if (e && p) {
    try {
      return { status: "signed-in", tokens: await openTokens(pending.privateJwk, e, p), returnTo: pending.returnTo };
    } catch {
      return { status: "ignored", reason: "unreadable" };
    }
  }
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) return { status: "ignored", reason: "no-session" };
  // An unsealed return (the phone opened the app straight from the sign-in redirect) must carry this request's key.
  if (params.get("k") !== pending.k) return { status: "ignored", reason: "wrong-request" };
  return { status: "signed-in", tokens: { access_token, refresh_token }, returnTo: pending.returnTo };
}
