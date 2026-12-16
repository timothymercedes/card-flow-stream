import { createClient } from "@supabase/supabase-js";
import { createMiddleware } from "@tanstack/react-start";
import { getRequest, getRequestHeader } from "@tanstack/react-start/server";

/** Caller credentials only. Never use a privileged client to authorize a caller. */
export function requestReadClient(authorization?: string) {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const url = process.env["SUPABASE_URL"];
  if (!key || !url) throw new Error("Access unavailable.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("apikey", key);
      if (authorization) headers.set("Authorization", authorization);
      else if (key.startsWith("sb_")) headers.delete("Authorization");
      return fetch(input, { ...init, headers });
    } },
  });
}

export async function assertActiveBearer(db: any, authorization: string): Promise<string> {
  if (!authorization.startsWith("Bearer ") || !authorization.slice(7)) throw new Error("Access unavailable.");
  const user = await db.auth.getUser(authorization.slice(7));
  if (user.error || !user.data?.user?.id) throw new Error("Access unavailable.");
  const active = await db.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("Access unavailable.");
  return user.data.user.id;
}

/** Global server-function gate covers old admin helpers that read role rows directly. */
export const enforceActiveAccount = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const authorization = getRequestHeader("authorization");
  if (authorization) {
    try {
      await assertActiveBearer(requestReadClient(authorization), authorization);
      const { betaAccountAllowed } = await import("./betaAccess.server");
      if (!await betaAccountAllowed(getRequest())) throw new Error("Beta access required.");
    }
    catch { throw new Error("Access unavailable."); }
  }
  return next();
});