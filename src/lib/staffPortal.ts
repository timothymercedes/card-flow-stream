export type StaffRole = "owner" | "admin" | "moderator" | "support";

/** Owner-only: revenue, the staff private-access log and every staff member's hours. */
const OWNER_ONLY_TABS: readonly string[] = ["revenue", "private_access", "staff_activity", "timesheets"];

/** Tabs each staff tier may open. Owner/admin get everything (revenue stays owner-only elsewhere). */
const MODERATOR_TABS = ["reports", "mod_reports", "verifications", "support", "lookup", "training"] as const;
const SUPPORT_TABS = ["support", "lookup", "training"] as const;

export function staffTier(roles: readonly string[]): StaffRole | null {
  if (roles.includes("owner")) return "owner";
  if (roles.includes("admin")) return "admin";
  if (roles.includes("moderator")) return "moderator";
  if (roles.includes("support")) return "support";
  return null;
}

export function canOpenStaffTab(roles: readonly string[], tab: string): boolean {
  const tier = staffTier(roles);
  if (tier === "owner") return true;
  if (tier === "admin") return !OWNER_ONLY_TABS.includes(tab);
  if (tier === "moderator") return (MODERATOR_TABS as readonly string[]).includes(tab);
  if (tier === "support") return (SUPPORT_TABS as readonly string[]).includes(tab);
  return false;
}

export function defaultStaffTab(roles: readonly string[]): string {
  return staffTier(roles) === "support" ? "support" : "reports";
}

export const STAFF_PORTAL_TITLE: Record<StaffRole, string> = {
  owner: "Owner Portal",
  admin: "Admin Portal",
  moderator: "Moderator Workspace",
  support: "Support Desk",
};

/** The portal name for the highest staff role held; null while roles are unknown or for members without a staff role. */
export function staffPortalTitle(roles: readonly string[]): string | null {
  const tier = staffTier(roles);
  return tier ? STAFF_PORTAL_TITLE[tier] : null;
}
