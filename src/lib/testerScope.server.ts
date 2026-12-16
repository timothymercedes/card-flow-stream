// Server reads made with the service credential skip the database's own tester rules,
// so they apply the same rule here. Fails closed: an unreadable list is an error, never "no testers".
import { testerHiddenIds } from "./testerScope";

const STAFF = ["owner", "admin", "moderator", "support"];

/** Tester accounts this viewer must not see. `db` is the service client. */
export async function hiddenTesterIds(db: any, viewerId: string | null): Promise<Set<string>> {
  const list = await db.rpc("tester_account_ids");
  if (list.error) throw new Error("Unavailable right now.");
  const ids = (list.data ?? []) as string[];
  if (ids.length === 0) return new Set();
  let staff = false;
  if (viewerId && !ids.includes(viewerId)) {
    const roles = await db.from("user_roles").select("role").eq("user_id", viewerId);
    if (roles.error) throw new Error("Unavailable right now.");
    staff = ((roles.data ?? []) as { role: string }[]).some((r) => STAFF.includes(r.role));
  }
  return testerHiddenIds(ids, viewerId, staff);
}

export async function testerHiddenFrom(db: any, viewerId: string | null, ownerId: string): Promise<boolean> {
  return (await hiddenTesterIds(db, viewerId)).has(ownerId);
}
