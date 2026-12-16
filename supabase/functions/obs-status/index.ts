// Probe a caller-owned Cloudflare Stream input. No provider credentials reach the browser.
import { verifyUser } from "../_shared/auth.ts";
import { issuedToCaller } from "../_shared/streamIssuance.ts";
import { mapObsProviderStatus, providerInputBelongsTo } from "../_shared/obsStatus.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const normalizeSecret = (value: string | undefined) => (value?.trim().replace(/^['"]|['"]$/g, "") ?? "").replace(/^Bearer\s+/i, "").trim();
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const readProviderJson = async (response: Response) => {
  const text = await response.text().catch(() => "");
  if (!text.trim()) return { parsed: null, text: "" };
  try { return { parsed: JSON.parse(text), text }; } catch { return { parsed: null, text }; }
};

// The caller may only query live inputs attached to their own OBS profile or streams.
async function ownsLiveInput(userId: string, liveInputId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !/^[a-f0-9]{32}$/i.test(liveInputId)) return false;
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  const id = encodeURIComponent(liveInputId);
  const uid = encodeURIComponent(userId);
  const a = await fetch(`${url}/rest/v1/obs_profiles?select=user_id&user_id=eq.${uid}&cf_live_input_id=eq.${id}&limit=1`, { headers: h, signal: AbortSignal.timeout(8000) });
  if (!a.ok) return false;
  const profiles = await a.json();
  if (Array.isArray(profiles) && profiles.some(row => row?.user_id === userId)) return true;
  const b = await fetch(`${url}/rest/v1/live_stream_credentials?select=stream_id,live_streams!inner(seller_id)&cf_live_input_id=eq.${id}&live_streams.seller_id=eq.${uid}&limit=1`, { headers: h, signal: AbortSignal.timeout(8000) });
  if (!b.ok) return false;
  const streams = await b.json();
  return Array.isArray(streams) && streams.some(row => row?.live_streams?.seller_id === userId);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST is required.' }, 405);
  try {
    let authTimer: ReturnType<typeof setTimeout> | undefined;
    const auth = await Promise.race([verifyUser(req), new Promise<{ ok: false; status: number; error: string }>(resolve => {
      authTimer = setTimeout(() => resolve({ ok: false, status: 503, error: 'Broadcast authorization timed out. Please retry.' }), 8000);
    })]).finally(() => { if (authTimer) clearTimeout(authTimer); });
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    const accountId = normalizeSecret(Deno.env.get("CLOUDFLARE_ACCOUNT_ID"));
    const apiToken = normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN"));
    if (!accountId || !apiToken) return json({ error: "Cloudflare Stream is not configured yet." }, 503);
    const raw = await req.text().catch(() => "");
    let body: { live_input_id?: unknown } = {};
    if (raw) { try { body = JSON.parse(raw); } catch { body = {}; } }
    if (!body.live_input_id) return json({ error: "live_input_id required" }, 400);
    const liveInputId = String(body.live_input_id);
    if (!(await issuedToCaller(auth.userId, liveInputId)) || !(await ownsLiveInput(auth.userId, liveInputId))) return json({ error: "Live input not found" }, 404);

    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/live_inputs/${encodeURIComponent(liveInputId)}`, {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: AbortSignal.timeout(8000),
    });
    const { parsed: j } = await readProviderJson(r);
    // Input ownership can change while the provider request is in flight.
    if (!(await ownsLiveInput(auth.userId, liveInputId))) return json({ error: 'Live input not found' }, 404);
    if (!r.ok) {
      if (r.status === 429 || r.status >= 500) return json({
        inputId: liveInputId, status: 'provider_unavailable', isInput: false,
        rateLimited: r.status === 429, retryAfterMs: r.status === 429 ? 30000 : 10000,
      });
      return json({ error: 'Broadcast status could not be verified. Please retry.' }, 502);
    }
    const result = j?.result;
    // The database link alone is caller-writable; the provider record must also name this caller as its creator.
    if (result && typeof result === 'object' && !providerInputBelongsTo(result, auth.userId)) return json({ error: 'Live input not found' }, 404);
    if (j?.success !== true || !result || typeof result !== 'object' || result.uid !== liveInputId || result.enabled !== true) {
      return json({ inputId: liveInputId, status: result?.uid === liveInputId && result?.enabled === false ? 'disconnected' : 'provider_unavailable', isInput: false, retryAfterMs: 10000 });
    }
    const status = mapObsProviderStatus(result);
    const v = result.videoEncode || result.video || {};
    const metric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    // No raw provider state/code/object can carry credentials into a response.
    return json({
      inputId: liveInputId, status, isInput: status === 'connected',
      bitrateKbps: metric(v.bitrate) === null ? null : Math.round(v.bitrate / 1000),
      fps: metric(v.fps), width: metric(v.width), height: metric(v.height), droppedFrames: metric(result.droppedFrames),
    });
  } catch {
    return json({ error: "Cloudflare Stream status is temporarily unavailable." }, 503);
  }
});
