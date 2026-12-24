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

/** A sign-in the auth server and the account-status rule have both confirmed for this exact token. */
export type VerifiedActor = { token: string; id: string; anonymous: boolean };

/** Both answers are required; they are asked together only to save a round trip, and any doubt refuses. */
export async function verifyActiveBearer(db: any, authorization: string): Promise<VerifiedActor> {
  if (!authorization.startsWith("Bearer ") || !authorization.slice(7)) throw new Error("Access unavailable.");
  const token = authorization.slice(7);
  const [user, active] = await Promise.all([db.auth.getUser(token), db.rpc("security_actor_active")]);
  if (user.error || !user.data?.user?.id) throw new Error("Access unavailable.");
  if (active.error || active.data !== true) throw new Error("Access unavailable.");
  return { token, id: user.data.user.id, anonymous: user.data.user.is_anonymous === true };
}

export async function assertActiveBearer(db: any, authorization: string): Promise<string> {
  return (await verifyActiveBearer(db, authorization)).id;
}

/** Global server-function gate covers old admin helpers that read role rows directly. */
export const enforceActiveAccount = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const authorization = getRequestHeader("authorization");
  if (authorization) {
    try {
      const db = requestReadClient(authorization);
      // Checked once here and handed on, so the beta rule does not ask the same two questions again.
      const actor = await verifyActiveBearer(db, authorization);
      const { betaAccountAllowed } = await import("./betaAccess.server");
      if (!await betaAccountAllowed(getRequest(), actor)) throw new Error("Beta access required.");
    }
    catch { throw new Error("Access unavailable."); }
  }
  return next();
});
