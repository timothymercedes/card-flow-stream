// Provision or disable a caller-owned Cloudflare Stream Live Input.
// Secret ingest credentials are returned only to the authenticated creator.
import { verifyUser } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const normalizeSecret = (value: string | undefined) => (value?.trim().replace(/^['"]|['"]$/g, "") ?? "").replace(/^Bearer\s+/i, "").trim();
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const providerUrl = (accountId: string, inputId = "") => `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/live_inputs${inputId ? `/${encodeURIComponent(inputId)}` : ""}`;

async function databaseOwnsInput(userId: string, inputId: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return false;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const id = encodeURIComponent(inputId), uid = encodeURIComponent(userId);
  const a = await fetch(`${url}/rest/v1/obs_profiles?select=user_id&user_id=eq.${uid}&cf_live_input_id=eq.${id}&limit=1`, { headers, signal: AbortSignal.timeout(8000) });
  if (a.ok && ((await a.json()) as unknown[]).length > 0) return true;
  const b = await fetch(`${url}/rest/v1/live_stream_credentials?select=stream_id,live_streams!inner(seller_id)&cf_live_input_id=eq.${id}&live_streams.seller_id=eq.${uid}&limit=1`, { headers, signal: AbortSignal.timeout(8000) });
  return b.ok && ((await b.json()) as unknown[]).length > 0;
}

async function disableOwnedInput(userId: string, accountId: string, token: string, inputId: string) {
  if (!/^[a-f0-9]{32}$/i.test(inputId)) throw new Error("Invalid live input identifier.");
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const currentResponse = await fetch(providerUrl(accountId, inputId), { headers, signal: AbortSignal.timeout(8000) });
  const current = await currentResponse.json().catch(() => null);
  if (!currentResponse.ok || !current?.success || current?.result?.uid !== inputId) throw new Error("Live input could not be verified.");
  if (current.result?.meta?.pullbid_user_id !== userId && !(await databaseOwnsInput(userId, inputId))) throw new Error("Live input not found.");
  const response = await fetch(providerUrl(accountId, inputId), { method: "PUT", headers, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(15000) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success || result?.result?.enabled !== false) throw new Error("Broadcast input disable was not confirmed.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await verifyUser(req);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    const accountId = normalizeSecret(Deno.env.get("CLOUDFLARE_ACCOUNT_ID"));
    const apiToken = normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN"));
    if (!accountId || !apiToken) return json({ error: "Cloudflare Stream is not configured yet." }, 503);
    const body = await req.json().catch(() => ({}));

    if (body?.disable_input_id) {
      await disableOwnedInput(auth.userId, accountId, apiToken, String(body.disable_input_id));
      return json({ disabled: true });
    }
    if (body?.diagnose) return json({ error: "Diagnostic provider metadata is not available from this endpoint." }, 403);

    const cf = await fetch(providerUrl(accountId), {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        meta: { name: typeof body?.meta_name === "string" ? body.meta_name.slice(0, 160) : "PullBid Live stream", pullbid_user_id: auth.userId },
        recording: { mode: "automatic", requireSignedURLs: false }, defaultCreator: auth.userId,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await cf.json().catch(() => null);
    if (!cf.ok || !data?.success) {
      const code = data?.errors?.[0]?.code;
      const isAuthFailure = cf.status === 400 && code === 9106;
      const isPermission = cf.status === 403 || code === 10002 || code === 10000;
      return json({
        error: isPermission ? "Live video setup needed: Cloudflare Stream write permission is missing." : isAuthFailure ? "Cloudflare Stream authentication failed." : "Cloudflare Stream could not create a live input.",
        setup_issue: isPermission || isAuthFailure, providerStatus: cf.status, providerCode: code ?? null,
      }, isAuthFailure ? 401 : 502);
    }

    const r = data.result ?? {};
    const live_input_id = typeof r.uid === "string" ? r.uid : "";
    const rtmps_url = typeof r?.rtmps?.url === "string" ? r.rtmps.url : "";
    const stream_key = typeof r?.rtmps?.streamKey === "string" ? r.rtmps.streamKey : "";
    const whip_url = typeof r?.webRTC?.url === "string" ? r.webRTC.url : "";
    if (!/^[a-f0-9]{32}$/i.test(live_input_id) || !rtmps_url || !stream_key || !whip_url.includes("/webRTC/publish")) {
      // A partial provider response must not leave an unowned, enabled orphan.
      if (/^[a-f0-9]{32}$/i.test(live_input_id)) {
        await fetch(providerUrl(accountId, live_input_id), { method: "PUT", headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(8000) }).catch(() => null);
      }
      return json({ error: "Cloudflare returned incomplete broadcast credentials. The incomplete input was disabled when possible." }, 502);
    }
    return json({
      live_input_id, rtmps_url, stream_key, whip_url,
      hls_url: `https://customer-${accountId}.cloudflarestream.com/${live_input_id}/manifest/video.m3u8`,
    });
  } catch {
    return json({ error: "Cloudflare Stream setup is temporarily unavailable." }, 503);
  }
});
