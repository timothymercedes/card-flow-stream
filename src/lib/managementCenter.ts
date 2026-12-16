// Management Center map: every existing management tool placed in one of seventeen departments (pure, client-safe).
// The menu only decides what is offered; each tool still checks the staff member's role itself, and the database rules decide.
import { canOpenStaffTab, staffTier, type StaffRole } from "./staffPortal";

export type MgmtGroup = "daily" | "platform" | "business";
export type MgmtTool = {
  key: string; label: string; about: string;
  /** A workspace inside the main management page (/admin?tab=…). */
  tab?: string;
  /** A workspace with its own page. */
  to?: string; search?: Record<string, string>;
  /** Other addresses that belong to this tool (detail pages). */
  also?: readonly string[];
  /** The lowest staff role the tool is offered to (page tools); tab tools follow the staff portal rules. */
  min?: StaffRole;
};
export type MgmtDepartment = { key: string; label: string; about: string; group: MgmtGroup; tools: readonly MgmtTool[] };

export const MGMT_GROUPS: readonly { key: MgmtGroup; label: string }[] = [
  { key: "daily", label: "Daily Operations" }, { key: "platform", label: "Platform Management" }, { key: "business", label: "Business Management" },
];

const RANK: Record<StaffRole, number> = { support: 1, moderator: 2, admin: 3, owner: 4 };
const finance = (tab: string, label: string, about: string): MgmtTool => ({ key: `finance-${tab}`, label, about, to: "/admin/finance", search: { tab }, min: "owner" });

export const MGMT_DEPARTMENTS: readonly MgmtDepartment[] = [
  { key: "dashboard", label: "Dashboard", group: "daily", about: "What needs attention today.", tools: [
    { key: "dashboard", label: "Dashboard", about: "Today's open work at a glance.", to: "/admin", min: "support" },
  ] },
  { key: "reports", label: "Reports", group: "daily", about: "Member reports, investigations and evidence.", tools: [
    { key: "mod_reports", label: "Report cases", about: "Reports with status, priority and the staff member assigned.", tab: "mod_reports" },
    { key: "reports", label: "Earlier reports", about: "Reports sent through the first report form.", tab: "reports" },
    { key: "evidence", label: "Evidence review", about: "Evidence attached to cases.", tab: "evidence" },
    { key: "message-evidence", label: "Message evidence", about: "Message records kept for cases.", to: "/admin/message-evidence", min: "admin" },
  ] },
  { key: "support", label: "Support", group: "daily", about: "Help members through support tickets.", tools: [
    { key: "support", label: "Support inbox", about: "Open tickets and replies.", tab: "support" },
    { key: "lookup", label: "Order lookup", about: "Find an order to help a member.", tab: "lookup" },
  ] },
  { key: "disputes", label: "Disputes", group: "daily", about: "Buyer and seller disputes, appeals and claims.", tools: [
    { key: "mod_disputes", label: "Dispute cases", about: "Disputes, responses, decisions and appeals.", tab: "mod_disputes" },
    { key: "disputes", label: "Earlier disputes", about: "Disputes opened through the first dispute form.", tab: "disputes" },
    { key: "insurance-claims", label: "Insurance claims", about: "Shipping protection claims.", to: "/admin/insurance-claims", min: "admin" },
    { key: "sale-evidence", label: "Live sale evidence", about: "Recorded proof of live sales.", to: "/admin/sale-evidence", min: "admin" },
  ] },
  { key: "orders", label: "Orders", group: "daily", about: "Orders, shipping and fulfillment.", tools: [
    { key: "orders", label: "All orders", about: "Orders that need attention and every order.", tab: "orders" },
    { key: "shipping-health", label: "Shipping health", about: "Late shipments and label problems.", to: "/admin/shipping-health", min: "admin" },
    { key: "bazaar-orders", label: "PB Bazaar orders", about: "Retail orders waiting for fulfillment approval.", to: "/admin/bazaar-orders", min: "admin" },
    { key: "refund-repayments", label: "Refund repayments", about: "Amounts sellers owe back after refunds.", to: "/admin/refund-repayments", min: "admin" },
    { key: "pickup-protection", label: "Local pickup", about: "Pickup handoffs and protection cases.", to: "/admin/pickup-protection", min: "admin" },
  ] },
  { key: "members", label: "Members", group: "platform", about: "Find a member and manage their account.", tools: [
    { key: "mod_users", label: "Member profiles", about: "Search by username, store name or member ID and open the full management profile.", tab: "mod_users" },
    { key: "users", label: "Accounts", about: "Recent sign-ups, live access and quick actions.", tab: "users" },
    { key: "verifications", label: "Verifications", about: "Seller verification requests.", tab: "verifications" },
    { key: "suspensions", label: "Restrictions", about: "Suspensions and bans in force.", tab: "suspensions" },
    { key: "names", label: "Name history", about: "Username and store-name changes.", tab: "names" },
    { key: "seller_badges", label: "Seller badges", about: "Verified, Approved and Trusted Seller status.", tab: "seller_badges" },
    { key: "vip", label: "VIP reviews", about: "VIP commission reviews.", tab: "vip" },
  ] },
  { key: "listings", label: "Listings", group: "platform", about: "Marketplace listings, stores and retail catalogs.", tools: [
    { key: "vehicles", label: "Vehicle listings", about: "Vehicle listings waiting for review.", to: "/admin/vehicles", min: "admin" },
    { key: "bazaar", label: "PB Bazaar stores", about: "Store review and catalog.", to: "/admin/bazaar", also: ["/admin/bazaar-preview/"], min: "admin" },
    { key: "bazaar-suppliers", label: "PB Bazaar suppliers", about: "Suppliers, costs and pricing.", to: "/admin/bazaar-suppliers", min: "admin" },
    { key: "bazaar-shopify", label: "Shopify products", about: "Shopify supplier products.", to: "/admin/bazaar-shopify", min: "admin" },
  ] },
  { key: "live", label: "Live Shows", group: "platform", about: "Live shows, giveaways and live messages.", tools: [
    { key: "giveaway-redraws", label: "Giveaway redraws", about: "Approve a new giveaway draw.", to: "/admin/giveaway-redraws", min: "admin" },
    { key: "communications", label: "Live communications", about: "Chat, calls and message evidence settings.", to: "/admin/communications", min: "admin" },
  ] },
  { key: "trades", label: "Trades", group: "platform", about: "PB Trade activity and problems.", tools: [
    { key: "trades", label: "Trade review", about: "Trades that need staff attention.", to: "/admin/trades", min: "admin" },
  ] },
  { key: "security", label: "Security", group: "platform", about: "Account safety, fraud and audit history.", tools: [
    { key: "fraud_security", label: "Alerts and fraud", about: "Security alerts, suspicious sign-ins and fraud flags.", tab: "fraud_security" },
    { key: "buyer_risk", label: "Buyer risk", about: "Buyers flagged for review.", tab: "buyer_risk" },
    { key: "identity-audit", label: "Identity audits", about: "Card identity records and their history.", to: "/admin/identity-audit", also: ["/admin/identity/"], min: "admin" },
    { key: "recovery", label: "Account recovery", about: "Recovery requests.", to: "/admin/recovery", min: "admin" },
    { key: "private_access", label: "Private access log", about: "Every time staff opened private information.", tab: "private_access" },
    { key: "audit", label: "Administration history", about: "Actions taken by staff.", tab: "audit" },
    { key: "mod_audit", label: "Moderation history", about: "Decisions on reports and restrictions.", tab: "mod_audit" },
  ] },
  { key: "finance", label: "Finance", group: "business", about: "Owner only. Company money, kept apart from seller, customer and tax money.", tools: [
    finance("overview", "Overview", "Company finance at a glance."),
    finance("platform", "Company earnings", "Commissions and company earnings, and company withdrawals."),
    finance("personal", "My seller earnings", "Your own sales as a seller, kept separate."),
    finance("audit", "All sales", "Every sale."),
    finance("sellers", "Sales per seller", "Sales grouped by seller."),
    finance("streams", "Sales per live show", "Sales grouped by live show."),
    finance("payouts", "Payouts and withdrawals", "Seller payouts and company withdrawals."),
    finance("transactions", "Transactions", "Every money movement."),
    finance("shipping", "Shipping Reserve", "Collections, label costs, surplus, shortfalls, corrections, reconciliation, withdrawals and reports."),
    { key: "withdrawal-monitor", label: "Withdrawal monitoring", about: "Seller withdrawals, bank confirmations, mismatches, payout control and alerts.", to: "/admin/owner/withdrawals", min: "owner" },
    { key: "launch-readiness", label: "Launch Readiness", about: "Launch checklist with recorded test evidence, failures and blockers.", to: "/admin/owner/launch-readiness", min: "owner" },
    { key: "pb-hub-phase2", label: "PB Hub · Phase 2", about: "Private inventory and Owner-only activation; public shopping is off until Phase 2 prerequisites pass.", to: "/admin/owner/pb-hub", min: "owner" },
    { key: "protection-reserve", label: "Company Protection Reserve", about: "Prepared and kept switched off.", to: "/admin/owner/protection-reserve", min: "owner" },
    { key: "founders", label: "Founder Program", about: "Applications, Founders, referrals, earnings, agreements and reports.", to: "/admin/owner/founders", min: "owner" },
    { key: "early-members", label: "Early Member Collection", about: "Read-only directory of the first 1,000 member badges and their assignment history.", to: "/admin/owner/early-members", min: "owner" },
    { key: "founder-account", label: "PullBid Founder Account", about: "Company-owned savings from unearned founder shares, by source.", to: "/admin/owner/founder-account", min: "owner" },
    { key: "tax", label: "Sales tax", about: "Tax collected and held for the authorities.", to: "/admin/tax", min: "owner" },
    finance("refunds", "Refunds", "Refunds and what they returned."),
    { key: "pickup-finance", label: "Pickup sales and tax", about: "Local pickup money, fees and tax.", to: "/admin/owner/pickup-finance", min: "owner" },
    finance("integrity", "Reconciliation and integrity", "Checks that the records agree with each other."),
    { key: "revenue", label: "Revenue records", about: "Company revenue entries and exports.", tab: "revenue" },
  ] },
  { key: "team", label: "Team", group: "business", about: "Staff, roles, attendance and accountability.", tools: [
    { key: "roles", label: "Staff and roles", about: "Staff directory, Add Staff, roles, access codes and removal.", tab: "roles" },
    { key: "timesheets", label: "Attendance", about: "Who is working, hours, breaks and corrections.", tab: "timesheets" },
    { key: "owner-timesheets", label: "Timesheets", about: "Every staff member's shifts.", to: "/admin/owner/timesheets", min: "owner" },
    { key: "staff-activity", label: "Staff activity", about: "What each staff member did.", to: "/admin/owner/staff-activity", min: "owner" },
    { key: "my-timesheet", label: "My timesheet", about: "Clock in, breaks and your own hours.", to: "/admin/timesheet", min: "support" },
  ] },
  { key: "promotions", label: "Promotions", group: "business", about: "Boosts, rewards and invitations.", tools: [
    { key: "boosts", label: "Listing boosts", about: "Promotions running and their limits.", to: "/admin/boosts", min: "admin" },
    { key: "collection-wheel", label: "Reward wheel", about: "Reward wheel settings.", to: "/admin/collection-wheel", min: "admin" },
    { key: "beta", label: "Invitations", about: "Early-access invitations.", tab: "beta" },
  ] },
  { key: "content", label: "Content", group: "business", about: "Posts, removed content and tutorials.", tools: [
    { key: "content-archive", label: "Content Archive", about: "Removed, edited and restored content.", to: "/admin/content-archive", min: "admin" },
    { key: "mod_content", label: "Retained content", about: "Content kept for review.", tab: "mod_content" },
    { key: "tutorials", label: "Tutorials", about: "Tutorial videos shown to members.", tab: "tutorials" },
  ] },
  { key: "performance", label: "Performance", group: "business", about: "How fast and reliable the platform is.", tools: [
    { key: "performance", label: "Performance Center", about: "Speed, errors and technical detail.", to: "/admin/performance", min: "admin" },
  ] },
  { key: "settings", label: "Settings", group: "business", about: "Testing tools and notifications.", tools: [
    { key: "push-subscriptions", label: "Notifications", about: "Push notification delivery.", to: "/admin/push-subscriptions", min: "admin" },
    { key: "test-accounts", label: "Test accounts", about: "Accounts used for testing.", to: "/admin/test-accounts", min: "admin" },
    { key: "checkout-test", label: "Checkout test", about: "Test-mode checkout check.", to: "/admin/checkout-test", min: "admin" },
  ] },
  { key: "help", label: "Help & Training", group: "business", about: "How to do each management task.", tools: [
    { key: "training", label: "Training Center", about: "Step-by-step guides for your role.", tab: "training" },
  ] },
];

export function toolVisible(tool: MgmtTool, roles: readonly string[]): boolean {
  const tier = staffTier(roles);
  if (!tier) return false;
  if (tool.tab) return canOpenStaffTab(roles, tool.tab);
  return RANK[tier] >= RANK[tool.min ?? "admin"];
}

/** The departments and tools this staff member is offered; a department with nothing to offer is left out. */
export function visibleDepartments(roles: readonly string[]): MgmtDepartment[] {
  return MGMT_DEPARTMENTS.map((d) => ({ ...d, tools: d.tools.filter((t) => toolVisible(t, roles)) })).filter((d) => d.tools.length > 0);
}

/** Which department and tool an address belongs to, so the menu and the page title always agree with the page. */
export function activeTool(pathname: string, search: { tab?: unknown }): { department: MgmtDepartment; tool: MgmtTool } | undefined {
  const tab = typeof search.tab === "string" ? search.tab : undefined;
  let best: { department: MgmtDepartment; tool: MgmtTool; score: number } | undefined;
  for (const department of MGMT_DEPARTMENTS) for (const tool of department.tools) {
    let score = 0;
    if (pathname === "/admin") score = tool.tab ? (tool.tab === tab ? 3 : 0) : tool.to === "/admin" && !tab ? 3 : 0;
    else if (tool.to && tool.to !== "/admin") {
      if (pathname === tool.to) score = tool.search ? (tool.search["tab"] === (tab ?? "overview") ? 4 : 2) : 3;
      else if (pathname.startsWith(`${tool.to}/`) || tool.also?.some((p) => pathname.startsWith(p))) score = 1;
    }
    if (score > (best?.score ?? 0)) best = { department, tool, score };
  }
  return best && { department: best.department, tool: best.tool };
}

/** Tools whose name, description or department fits the words typed in the management search. */
export function searchTools(departments: readonly MgmtDepartment[], words: string): { department: MgmtDepartment; tool: MgmtTool }[] {
  const typed = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!typed.length) return [];
  return departments.flatMap((department) => department.tools.filter((tool) => {
    const hay = `${tool.label} ${tool.about} ${department.label}`.toLowerCase();
    return typed.every((w) => hay.includes(w));
  }).map((tool) => ({ department, tool })));
}
