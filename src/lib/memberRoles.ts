import { supabase } from "@/integrations/supabase/client";
import { sharedRead } from "./sharedRead";

/**
 * The signed-in member's own roles, read once per page for every part of the header that asks.
 * Used only to decide which menu items to show; the database rules remain the real check.
 */
export async function memberRoles(userId: string): Promise<string[]> {
  const { data } = await sharedRead(`roles:${userId}`, 60_000, () => supabase.from("user_roles").select("role").eq("user_id", userId));
  return (data ?? []).map((r) => String(r.role));
}
export const isStaffRole = (roles: string[]) => roles.some((r) => r === "owner" || r === "admin" || r === "moderator" || r === "support");
