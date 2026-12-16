// Cloudflare Calls SFU proxy.
// The browser never sees the App Token — all signed requests go through here.
// Endpoints:
//   POST  /sessions/new                -> create a Calls session
//   POST  /sessions/:id/tracks/new     -> add local tracks (publish) or pull remote tracks
//   PUT   /sessions/:id/renegotiate    -> renegotiate SDP
//   PUT   /sessions/:id/tracks/close   -> close tracks
import { verifyUser } from "../_shared/auth.ts";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
};

function getCallsConfig() {
  const rawAppId = Deno.env.get("CLOUDFLARE_CALLS_APP_ID")?.trim();
  const appId = rawAppId?.replace(/-/g, "");
  const appToken = Deno.env.get("CLOUDFLARE_CALLS_APP_TOKEN")?.trim();

  return {
    rawAppId,
    appId,
    appToken,
    base: `https://rtc.live.cloudflare.com/v1/apps/${appId}`,
  };
}

function jwtClaimKeys(token?: string) {
  try {
    const payload = token?.split(".")[1];
    if (!payload) return [];
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
    return Object.keys(JSON.parse(json)).sort();
  } catch {
    return [];
  }
}

function isRealtimeKitMeetingToken(token?: string) {
  const keys = jwtClaimKeys(token);
  return keys.includes("meetingId") && keys.includes("participantId");
}

function requestHasBearer(req: Request) {
  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  return !!authHeader?.toLowerCase().startsWith("bearer ");
}

function isReceiveOnlyTracksRequest(path: string, method: string, body: string | undefined) {
  if (method !== "POST" || !/^\/sessions\/[A-Za-z0-9_-]{1,128}\/tracks\/new$/.test(path)) return false;
  try {
    const parsed = JSON.parse(body || "{}");
    const tracks = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
    return tracks.length > 0 && tracks.every((track: any) => track?.location === "remote");
  } catch {
    return false;
  }
}

const ALLOWED_SFU_PATHS = [
  /^\/sessions\/new$/,
  /^\/sessions\/[A-Za-z0-9_-]{1,128}$/,
  /^\/sessions\/[A-Za-z0-9_-]{1,128}\/(renegotiate|tracks\/new|tracks\/close)$/,
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const url = new URL(req.url);
  // strip "/cf-calls" prefix from edge function routing
  const path = url.pathname.replace(/^\/cf-calls/, "") || "/";
  const body = req.method === "GET" ? undefined : await req.text();
  const publicViewerRequest = false;

  const auth = publicViewerRequest ? null : await verifyUser(req);
  if (auth && !auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { ...CORS, "content-type": "application/json" },
    });
  }

  const dbgUrl = new URL(req.url);
  if (dbgUrl.pathname.endsWith("/_probe")) {
    // Diagnostic probe — admin/owner only. Leaks internal Cloudflare Calls
    // configuration if exposed, so it must be gated behind authentication
    // AND an elevated role.
    const { userHasAdminRole } = await import("../_shared/auth.ts");
    if (!auth) {
      return new Response(JSON.stringify({ error: "Missing Authorization bearer token" }), {
        status: 401,
        headers: { ...CORS, "content-type": "application/json" },
      });
    }
    const isAdmin = await userHasAdminRole(auth.userId, auth.token);
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...CORS, "content-type": "application/json" },
      });
    }
    const config = getCallsConfig();
    const r = await fetch(`${config.base}/sessions/new`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.appToken}`, "Content-Type": "application/json" },
    });
    const text = await r.text();
    return new Response(
      JSON.stringify({
        rawAppIdLen: config.rawAppId?.length,
        appIdLen: config.appId?.length,
        appIdPrefix: config.appId?.slice(0, 8),
        tokenLen: config.appToken?.length,
        tokenLooksLikeJwt: (config.appToken?.split(".").length ?? 0) === 3,
        tokenClaimKeys: jwtClaimKeys(config.appToken),
        status: r.status,
        ok: r.ok,
        bodyPreview: text.slice(0, 80),
      }),
      { headers: { ...CORS, "content-type": "application/json" } },
    );
  }

  const config = getCallsConfig();
  if (!config.appId || !config.appToken) {
    return new Response(JSON.stringify({ error: "Cloudflare Calls not configured" }), {
      status: 500,
      headers: { ...CORS, "content-type": "application/json" },
    });
  }
  if (isRealtimeKitMeetingToken(config.appToken)) {
    return new Response(
      JSON.stringify({
        error:
          "Cloudflare token is a Realtime meeting participant token, but this live video feature needs the SFU App Secret.",
      }),
      {
        status: 500,
        headers: { ...CORS, "content-type": "application/json" },
      },
    );
  }
  // Only forward known Cloudflare Calls session routes with strict session ids.
  if (!ALLOWED_SFU_PATHS.some((re) => re.test(path))) {
    return new Response(JSON.stringify({ error: "Unsupported route" }), { status: 404, headers: { ...CORS, "content-type": "application/json" } });
  }
  // Session ownership: only the member who created a Calls session may act on it.
  const SB_URL = Deno.env.get("SUPABASE_URL")!;
  const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sbHeaders = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };
  const sessionMatch = path.match(/^\/sessions\/([A-Za-z0-9_-]{1,128})(?:\/|$)/);
  const targetSession = sessionMatch && sessionMatch[1] !== "new" ? sessionMatch[1] : null;
  if (!auth?.ok) {
    return new Response(JSON.stringify({ error: "Sign in required" }), { status: 401, headers: { ...CORS, "content-type": "application/json" } });
  }
  if (targetSession) {
    const r = await fetch(`${SB_URL}/rest/v1/cf_call_sessions?session_id=eq.${encodeURIComponent(targetSession)}&select=user_id`, { headers: sbHeaders });
    const rows = r.ok ? await r.json() : [];
    if (!Array.isArray(rows) || rows[0]?.user_id !== auth.userId) {
      return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...CORS, "content-type": "application/json" } });
    }
  }
  // Pulling someone else's audio or video: every remote session named in the request must be one this member
  // is allowed to watch. Without this, any signed-in member could name another show's or call's session.
  if (req.method === "POST" && /\/tracks\/new$/.test(path)) {
    const refuse = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { ...CORS, "content-type": "application/json" } });
    let tracks: unknown;
    try { tracks = JSON.parse(body || "{}")?.tracks; } catch { return refuse(400, "Invalid request"); }
    if (!Array.isArray(tracks) || tracks.length === 0 || tracks.length > 16) return refuse(400, "Invalid request");
    const remoteSessions = new Set<string>();
    for (const t of tracks as Array<Record<string, unknown>>) {
      if (t?.location === "remote") {
        if (typeof t.sessionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(t.sessionId)) return refuse(400, "Invalid request");
        if (t.sessionId !== targetSession) remoteSessions.add(t.sessionId);
      } else if (t?.location !== "local" || t.sessionId !== undefined) {
        return refuse(400, "Invalid request");
      }
    }
    const rows = async (query: string): Promise<Array<Record<string, unknown>> | null> => {
      const r = await fetch(`${SB_URL}/rest/v1/${query}`, { headers: sbHeaders });
      if (!r.ok) return null;
      const j = await r.json();
      return Array.isArray(j) ? j : null;
    };
    const uid = encodeURIComponent(auth.userId);
    for (const remote of remoteSessions) {
      const sid = encodeURIComponent(remote);
      // Who really opened that session: a published row naming it counts only when it belongs to that same member.
      const owner = (await rows(`cf_call_sessions?session_id=eq.${sid}&select=user_id`))?.[0]?.user_id;
      if (typeof owner !== "string") return refuse(403, "Forbidden");
      const own = encodeURIComponent(owner);
      let allowed = false;
      // Live shows: public shows are open to signed-in viewers; private shows only to the host and on-stage co-hosts.
      const published = await rows(`stream_cohost_tracks?session_id=eq.${sid}&user_id=eq.${own}&select=stream_id`);
      for (const row of published ?? []) {
        const streamId = encodeURIComponent(String(row.stream_id));
        const show = (await rows(`live_streams?id=eq.${streamId}&select=seller_id,is_private`))?.[0];
        if (!show) continue;
        if (show.is_private !== true || show.seller_id === auth.userId) { allowed = true; break; }
        const onStage = await rows(`stream_collab_participants?stream_id=eq.${streamId}&user_id=eq.${uid}&select=id&limit=1`);
        if (onStage?.length) { allowed = true; break; }
      }
      // Private calls: only someone who has joined the same call.
      if (!allowed) {
        const calls = await rows(`private_call_participants?session_id=eq.${sid}&user_id=eq.${own}&select=call_id`);
        for (const row of calls ?? []) {
          const mine = await rows(`private_call_participants?call_id=eq.${encodeURIComponent(String(row.call_id))}&user_id=eq.${uid}&status=eq.joined&select=user_id&limit=1`);
          if (mine?.length) { allowed = true; break; }
        }
      }
      if (!allowed) return refuse(403, "Forbidden");
    }
  }
  try {
    const upstream = await fetch(`${config.base}${path}`, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${config.appToken}`,
        "Content-Type": "application/json",
      },
      body: body && body.length > 0 ? body : undefined,
    });
    const text = await upstream.text();
    if (path === "/sessions/new" && upstream.ok) {
      try {
        const sid = JSON.parse(text)?.sessionId;
        if (typeof sid === "string" && sid) {
          await fetch(`${SB_URL}/rest/v1/cf_call_sessions`, {
            method: "POST",
            headers: { ...sbHeaders, Prefer: "resolution=ignore-duplicates" },
            body: JSON.stringify({ session_id: sid, user_id: auth.userId }),
          });
        }
      } catch { /* ownership row is best-effort; later calls will be refused without it */ }
    }
    return new Response(text, {
      status: upstream.status,
      headers: {
        ...CORS,
        "content-type": upstream.headers.get("content-type") || "application/json",
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...CORS, "content-type": "application/json" },
    });
  }
});
