// Provision or disable a caller-owned Cloudflare Stream Live Input.
// Secret ingest credentials are returned only to the authenticated creator.
import { verifyUser } from "../_shared/auth.ts";
import { confirmedPrivateRecording, liveInputRecording, PRIVATE_FLEX_SIGNING_SETUP_ERROR } from "./privacy.ts";
import { privateWhipStorageReady } from './storage-contract.ts';
import { playbackHlsUrl } from './playback.ts';
import { callerMayProvision, HOST_VERIFICATION_REQUIRED } from './eligibility.ts';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const normalizeSecret = (value: string | undefined) => (value?.trim().replace(/^['"]|['"]$/g, "") ?? "").replace(/^Bearer\s+/i, "").trim();
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
import { issuedToCaller, recordIssuance } from "../_shared/streamIssuance.ts";
const providerUrl = (accountId: string, inputId = "") => `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/live_inputs${inputId ? `/${encodeURIComponent(inputId)}` : ""}`;

async function disableOwnedInput(userId: string, accountId: string, token: string, inputId: string) {
  if (!/^[a-f0-9]{32}$/i.test(inputId)) throw new Error("Invalid live input identifier.");
  if (!(await issuedToCaller(userId, inputId))) throw new Error("Live input not found.");
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const currentResponse = await fetch(providerUrl(accountId, inputId), { headers, signal: AbortSignal.timeout(8000) });
  const current = await currentResponse.json().catch(() => null);
  if (!currentResponse.ok || !current?.success || current?.result?.uid !== inputId) throw new Error("Live input could not be verified.");
  // Ownership comes only from the provider-side tag written at creation; the
  // caller-writable mapping tables can never authorize disabling an input.
  if (current.result?.meta?.pullbid_user_id !== userId) throw new Error("Live input not found.");
  const response = await fetch(providerUrl(accountId, inputId), { method: "PUT", headers, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(15000) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success || result?.result?.enabled !== false) throw new Error("Broadcast input disable was not confirmed.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST is required.' }, 405);
  try {
    const auth = await verifyUser(req);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    const accountId = normalizeSecret(Deno.env.get("CLOUDFLARE_ACCOUNT_ID"));
    const apiToken = normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN"));
    if (!accountId || !apiToken) return json({ error: "Cloudflare Stream is not configured yet." }, 503);
    const body = await req.json().catch(() => ({}));

    if (body?.rotate || body?.rotate_input_id || body?.replace_input_id) {
      return json({ error: 'Key rotation is unavailable until same-input rotation and confirmed cleanup are verified. Your current connection is unchanged.', setup_code: 'OBS_ROTATION_UNAVAILABLE' }, 409);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['meta_name', 'is_private', 'disable_input_id', 'diagnose'].includes(key))) {
      return json({ error: 'Unsupported broadcast operation. Your connection is unchanged.' }, 400);
    }
    if (body?.disable_input_id) {
      await disableOwnedInput(auth.userId, accountId, apiToken, String(body.disable_input_id));
      return json({ disabled: true });
    }
    if (body?.diagnose) return json({ error: "Diagnostic provider metadata is not available from this endpoint." }, 403);

    const databaseUrl = Deno.env.get('SUPABASE_URL');
    const databaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!databaseUrl || !databaseKey || !(await privateWhipStorageReady(projection => fetch(
      `${databaseUrl}/rest/v1/${projection}`, {
        headers: { apikey: databaseKey, Authorization: `Bearer ${databaseKey}` },
        signal: AbortSignal.timeout(8000),
      },
    )))) {
      // Current shared schema lacks this field. Never provision and then fall back to public storage.
      return json({ error: 'Private broadcast storage is not ready. Stream creation is disabled until the approved storage rollout.', setup_code: 'PRIVATE_WHIP_STORAGE_REQUIRED' }, 503);
    }

    // The Flex page asks for verification too, but only this server check decides: an unverified
    // account never gets a broadcast input, whatever the browser sends.
    if (!(await callerMayProvision(auth.userId, projection => fetch(`${databaseUrl}/rest/v1/${projection}`, {
      headers: { apikey: databaseKey, Authorization: `Bearer ${databaseKey}` },
      signal: AbortSignal.timeout(8000),
    })))) {
      return json({ error: HOST_VERIFICATION_REQUIRED, setup_code: 'HOST_VERIFICATION_REQUIRED' }, 403);
    }

    const isPrivate = body?.is_private === true;
    const signingConfigured = !!(normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_SIGNING_KEY_ID")) && normalizeSecret(Deno.env.get("CLOUDFLARE_STREAM_SIGNING_JWK")));
    let recording: ReturnType<typeof liveInputRecording>;
    try {
      recording = liveInputRecording(isPrivate, signingConfigured);
    } catch {
      // Fail before the provider POST: an unsigned private input must never exist.
      return json({ error: PRIVATE_FLEX_SIGNING_SETUP_ERROR, setup_issue: true, setup_code: "PRIVATE_FLEX_SIGNING_REQUIRED" }, 503);
    }

    const cf = await fetch(providerUrl(accountId), {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        meta: { name: typeof body?.meta_name === "string" ? body.meta_name.slice(0, 160) : "PullBid Live stream", pullbid_user_id: auth.userId },
        recording, defaultCreator: auth.userId,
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
    if (isPrivate && !confirmedPrivateRecording(r)) {
      if (/^[a-f0-9]{32}$/i.test(live_input_id)) {
        await fetch(providerUrl(accountId, live_input_id), { method: "PUT", headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(8000) }).catch(() => null);
      }
      return json({ error: "Cloudflare did not confirm signed playback and the approved origins. The input was disabled when possible; no Flex room was created.", setup_issue: true }, 502);
    }
    const rtmps_url = typeof r?.rtmps?.url === "string" ? r.rtmps.url : "";
    const stream_key = typeof r?.rtmps?.streamKey === "string" ? r.rtmps.streamKey : "";
    const whip_url = typeof r?.webRTC?.url === "string" ? r.webRTC.url : "";
    const hls_url = playbackHlsUrl(r, live_input_id);
    if (!/^[a-f0-9]{32}$/i.test(live_input_id) || !rtmps_url || !stream_key || !whip_url.includes("/webRTC/publish") || !hls_url) {
      // A partial provider response must not leave an unowned, enabled orphan.
      if (/^[a-f0-9]{32}$/i.test(live_input_id)) {
        await fetch(providerUrl(accountId, live_input_id), { method: "PUT", headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(8000) }).catch(() => null);
      }
      return json({ error: "Cloudflare returned incomplete broadcast credentials. The incomplete input was disabled when possible." }, 502);
    }
    if (!(await recordIssuance(auth.userId, live_input_id))) {
      await fetch(providerUrl(accountId, live_input_id), { method: "PUT", headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(8000) }).catch(() => null);
      return json({ error: "The new broadcast connection could not be recorded. It was disabled; please retry." }, 503);
    }
    return json({
      live_input_id, rtmps_url, stream_key, whip_url, hls_url,
    });
  } catch {
    return json({ error: "Cloudflare Stream setup is temporarily unavailable." }, 503);
  }
});
