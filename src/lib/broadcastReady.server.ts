// Server-side answer to "is this show's broadcast really reaching the video service right now?". The seller's page
// asks before it starts an auction round, so a round cannot start on the page's own belief alone.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type BroadcastReadiness =
  | { ready: true; source: "provider" | "no_provider" }
  | { ready: false; reason: "not_connected" | "not_host" | "not_live" }
  /** The video service did not answer. The page then relies on what it can see itself, and says so. */
  | { ready: null; reason: "provider_unavailable" };

const INPUT_IN_PLAYBACK = /^https:\/\/customer-[a-z0-9]+\.cloudflarestream\.com\/([a-f0-9]{32})\/manifest\/video\.m3u8$/i;
export const inputIdFromPlayback = (url: string | null | undefined): string | null => (url ? INPUT_IN_PLAYBACK.exec(url)?.[1] ?? null : null);

/** What the video service's record of a live input says about the connection. */
export function providerSaysConnected(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const result = (payload as { result?: unknown }).result;
  if (!result || typeof result !== "object" || (result as { enabled?: unknown }).enabled === false) return false;
  const status = (result as { status?: unknown }).status;
  const current = status && typeof status === "object" ? (status as { current?: unknown }).current : null;
  const state = current && typeof current === "object" ? (current as { state?: unknown }).state : null;
  return state === "connected" || state === "reconnected";
}

export type ReadinessDeps = {
  show: (streamId: string) => Promise<{ seller_id: string; status: string | null; mode: string | null; cf_playback_hls: string | null } | null>;
  provider: (inputId: string) => Promise<{ ok: boolean; status: number; body: unknown }>;
};

export async function broadcastReadiness(userId: string, streamId: string, deps: ReadinessDeps): Promise<BroadcastReadiness> {
  const show = await deps.show(streamId);
  if (!show || show.seller_id !== userId) return { ready: false, reason: "not_host" };
  // A show still connecting may have its first round start it; only an ended show or a Flex room is refused here.
  if (show.status === "ended" || show.mode === "show_off") return { ready: false, reason: "not_live" };
  const inputId = inputIdFromPlayback(show.cf_playback_hls);
  // Shows without a video-service broadcast (older setups) have nothing to ask; the page's own checks apply.
  if (!inputId) return { ready: true, source: "no_provider" };
  let answer: { ok: boolean; status: number; body: unknown };
  try { answer = await deps.provider(inputId); } catch { return { ready: null, reason: "provider_unavailable" }; }
  if (!answer.ok) return answer.status === 404 ? { ready: false, reason: "not_connected" } : { ready: null, reason: "provider_unavailable" };
  return providerSaysConnected(answer.body) ? { ready: true, source: "provider" } : { ready: false, reason: "not_connected" };
}

export const liveReadinessDeps = (): ReadinessDeps => ({
  show: async (streamId) => {
    const { data } = await supabaseAdmin.from("live_streams").select("seller_id,status,mode,cf_playback_hls").eq("id", streamId).maybeSingle();
    return (data as { seller_id: string; status: string | null; mode: string | null; cf_playback_hls: string | null } | null) ?? null;
  },
  provider: async (inputId) => {
    const clean = (v: string | undefined) => (v?.trim().replace(/^['"]|['"]$/g, "") ?? "").replace(/^Bearer\s+/i, "").trim();
    const account = clean(process.env["CLOUDFLARE_ACCOUNT_ID"]), token = clean(process.env["CLOUDFLARE_STREAM_API_TOKEN"]);
    if (!account || !token) return { ok: false, status: 503, body: null };
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/stream/live_inputs/${inputId}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(6000) });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
  },
});
