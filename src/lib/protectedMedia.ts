import { supabase } from "@/integrations/supabase/client";

/** Local blobs are not transferable authorization links; every new fetch rechecks permission. */
export async function fetchProtectedMedia(reference: string, signal?: AbortSignal) {
  if (!reference.startsWith("/api/secure-media?") && !reference.startsWith("/api/storage-media?")) throw new Error("Media unavailable.");
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const response = await fetch(reference, {
    method: "POST", cache: "no-store", ...(signal ? { signal } : {}),
    headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!response.ok) throw new Error("Media unavailable.");
  const blob = await response.blob();
  const { data: latest } = await supabase.auth.getSession();
  if (latest.session?.user.id !== session?.user.id) throw new Error("Media unavailable.");
  return URL.createObjectURL(blob);
}

// The next story is fetched (with its own permission check) while the current one is on screen, so
// moving forward is instant. Only one is held, for one member, for half a minute, and it is used once.
const AHEAD_MS = 30_000;
let ahead: { key: string; at: number; controller: AbortController; url: Promise<string | null> } | null = null;
function dropAhead() {
  const old = ahead; ahead = null;
  if (!old) return;
  old.controller.abort(); void old.url.then((u) => { if (u) URL.revokeObjectURL(u); });
}
export function preloadProtectedMedia(reference: string, identity: string) {
  const key = `${identity}|${reference}`;
  if (!reference.startsWith("/api/secure-media?") || (ahead?.key === key && Date.now() - ahead.at < AHEAD_MS)) return;
  dropAhead();
  const controller = new AbortController();
  ahead = { key, at: Date.now(), controller, url: fetchProtectedMedia(reference, controller.signal).catch(() => null) };
}
/** Hands over the preloaded copy for exactly this member and story, if it is still fresh. */
export async function takePreloadedMedia(reference: string, identity: string): Promise<string | null> {
  const hit = ahead;
  if (!hit || hit.key !== `${identity}|${reference}`) return null;
  ahead = null;
  const url = await hit.url;
  if (url && Date.now() - hit.at > AHEAD_MS) { URL.revokeObjectURL(url); return null; }
  return url;
}
export function cancelPreloadedMedia() { dropAhead(); }