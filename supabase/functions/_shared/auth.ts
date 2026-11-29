// Shared auth helper for edge functions.
// Verifies the caller's Supabase JWT and optionally checks for an admin/owner role.

function config() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) throw new Error("Access unavailable.");
  return { url, key };
}

export type AuthOk = { ok: true; userId: string; token: string };
export type AuthFail = { ok: false; status: number; error: string };

export async function verifyUser(req: Request): Promise<AuthOk | AuthFail> {
  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return { ok: false, status: 401, error: "Missing Authorization bearer token" };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { ok: false, status: 401, error: "Empty bearer token" };

  try {
    const { url, key } = config();
    const r = await fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: key },
    });
    if (!r.ok) return { ok: false, status: 401, error: "Invalid or expired token" };
    const u = await r.json();
    if (!u?.id) return { ok: false, status: 401, error: "No user for token" };
    return { ok: true, userId: u.id, token };
  } catch {
    return { ok: false, status: 401, error: "Auth verification failed" };
  }
}

export async function userHasAdminRole(userId: string, token: string): Promise<boolean> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(userId) || !token) return false;
    const { url, key } = config();
    const headers = { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const user = await fetch(`${url}/auth/v1/user`, { headers });
    if (!user.ok || (await user.json())?.id !== userId) return false;
    const active = await fetch(`${url}/rest/v1/rpc/security_actor_active`, { method: "POST", headers, body: "{}" });
    if (!active.ok || await active.json() !== true) return false;
    const r = await fetch(
      `${url}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(userId)}&role=in.(admin,owner)&select=role`,
      { headers },
    );
    if (!r.ok) return false;
    const rows = await r.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}
