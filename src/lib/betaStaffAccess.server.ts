/**
 * Staff exemption from the private-beta screen. Decided only on the server: the sign-in token is
 * verified with the auth server and the roles come from the roles table. Nothing the browser says
 * about its own role is read, and any doubt (missing token, read error, suspension, deactivation) means "no".
 */
export const BETA_STAFF_ROLES = ["owner", "admin", "moderator", "support"] as const;

type VerifiedUser = { id?: string; is_anonymous?: boolean; email_confirmed_at?: string | null; phone_confirmed_at?: string | null };
type Rows<T> = { data: T[] | null; error: unknown };
export type StaffAccessDb = {
  auth: { getUser: (token: string) => Promise<{ data: { user: VerifiedUser | null } | null; error: unknown }> };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // An API key is not a person's sign-in.
  return token && !token.startsWith("sb_") ? token : null;
}

export async function staffPassesBeta(request: Request, db: StaffAccessDb, now: number = Date.now()): Promise<boolean> {
  const token = bearerToken(request);
  if (!token) return false;
  try {
    const { data, error } = await db.auth.getUser(token);
    const user = data?.user;
    if (error || !user?.id || user.is_anonymous) return false;
    if (!user.email_confirmed_at && !user.phone_confirmed_at) return false;

    const roles = (await db.from("user_roles").select("role").eq("user_id", user.id).in("role", [...BETA_STAFF_ROLES])) as Rows<{ role: string }>;
    if (roles.error || !roles.data) return false;
    if (!roles.data.some((r) => (BETA_STAFF_ROLES as readonly string[]).includes(r.role))) return false;

    const holds = (await db.from("user_suspensions").select("expires_at").eq("user_id", user.id).eq("active", true)) as Rows<{ expires_at: string | null }>;
    if (holds.error || !holds.data) return false;
    if (holds.data.some((s) => !s.expires_at || new Date(s.expires_at).getTime() > now)) return false;

    // A deactivated account has given up all access, staff exemption included.
    const off = (await db.from("account_deactivations").select("user_id").eq("user_id", user.id)) as Rows<{ user_id: string }>;
    if (off.error || !off.data) return false;
    return off.data.length === 0;
  } catch {
    return false;
  }
}
