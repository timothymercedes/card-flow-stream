// Probe a caller-owned Cloudflare Stream input. No provider credentials reach the browser.
import { verifyUser } from "../_shared/auth.ts";
import { mapObsProviderStatus } from "../_shared/obsStatus.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const normalizeSecret = (value: string | undefined) => (value?.trim().replace(/^['"]|['"]$/g, "") ?? "").replace(/^Bearer\s+/i, "").trim();
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const readProviderJson = async (response: Response) => {
  const text = await response.text().catch(() => "");
  if (!text.trim()) return { parsed: null, text: "" };
  try { return { parsed: JSON.parse(text), text }; } catch { return { parsed: null, text }; }
};

// The caller may only query live inputs attached to their own OBS profile or streams.
async function ownsLiveInput(userId: string, liveInputId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !/^[A-Za-z0-9_-]{1,128}$/.test(liveInputId)) return false;
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  const id = encodeURIComponent(liveInputId);
  const uid = encodeURIComponent(userId);
  const a = await fetch(`${url}/rest/v1/obs_profiles?select=user_id&user_id=eq.${uid}&cf_live_input_id=eq.${id}&limit=1`, { headers: h, signal: AbortSignal.timeout(8000) });
  if (a.ok && ((await a.json()) as unknown[]).length > 0) return true;
  const b = await fetch(`${url}/rest/v1/live_stream_credentials?select=stream_id,live_streams!inner(seller_id)&cf_live_input_id=eq.${id}&live_streams.seller_id=eq.${uid}&limit=1`, { headers: h, signal: AbortSignal.timeout(8000) });
  return b.ok && ((await b.json()) as unknown[]).length > 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await verifyUser(req);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    const accountId = normalizeSecret(Deno.env.get("CLOUDFLARE_ACCOUNT_ID"));
    const apiToken = normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN"));
    if (!accountId || !apiToken) return json({ error: "Cloudflare Stream is not configured yet." }, 503);
    const raw = await req.text().catch(() => "");
    let body: { live_input_id?: unknown } = {};
    if (raw) { try { body = JSON.parse(raw); } catch { body = {}; } }
    if (!body.live_input_id) return json({ error: "live_input_id required" }, 400);
    const liveInputId = String(body.live_input_id);
    if (!(await ownsLiveInput(auth.userId, liveInputId))) return json({ error: "Live input not found" }, 404);

    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/live_inputs/${encodeURIComponent(liveInputId)}`, {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: AbortSignal.timeout(8000),
    });
    const { parsed: j } = await readProviderJson(r);
    if (!r.ok || j?.success === false) {
      const code = j?.errors?.[0]?.code;
      if (r.status === 429 || r.status >= 500) return json({
        status: "provider_unavailable", isInput: false, rateLimited: r.status === 429,
        fallback: true, retryAfterMs: r.status === 429 ? 30000 : 10000,
        providerStatus: r.status, providerCode: code ?? null,
      });
      return json({ error: code === 9106 ? "Cloudflare Stream authentication failed." : "Cloudflare Stream status is unavailable.", providerStatus: r.status, providerCode: code ?? null }, code === 9106 ? 401 : 502);
    }
    const result = j?.result;
    if (!result || typeof result !== "object") return json({ status: "provider_unavailable", isInput: false, fallback: true, retryAfterMs: 10000 });
    const current = result?.status?.current ?? result?.status ?? {};
    const cfStatus = typeof current?.state === "string" ? current.state : "unknown";
    const status = mapObsProviderStatus(result);
    const isInput = status === "connected";
    const v = result?.videoEncode || result?.video || {};
    return json({
      status, isInput, cfStatus,
      bitrateKbps: v?.bitrate ? Math.round(Number(v.bitrate) / 1000) : null,
      fps: v?.fps ?? null, width: v?.width ?? null, height: v?.height ?? null,
      droppedFrames: result?.droppedFrames ?? null,
    });
  } catch {
    return json({ error: "Cloudflare Stream status is temporarily unavailable." }, 503);
  }
});
