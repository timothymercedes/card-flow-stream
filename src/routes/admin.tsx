import { PagedRecords } from '@/components/admin/ManagementKit';
import { labelReprintEligible, hasShippingLabel } from "@/lib/shippingStages";
import { readCountedPage } from "@/lib/managementLists";
import { ManagementPagination } from "@/components/ManagementPagination";
import { announceEventFn } from "@/lib/eventEmail.functions";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { StaffCodeGate } from "@/components/security/StaffCodeGate";
import { createFileRoute, Link, Outlet, useMatchRoute } from "@tanstack/react-router";
import { ManagementDashboard } from "@/components/admin/ManagementDashboard";
import { TeamDirectory } from "@/components/admin/TeamDirectory";
import { StaffTrainingCenter } from "@/components/admin/StaffTrainingCenter";
import { isDisputeClosedForParties, isMissingRpc, planLifecycleTransition } from "@/lib/disputeWorkflow";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { StaffPortalTwoStep } from "@/components/security/TwoStepVerify";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS } from "@/lib/orderAddresses";
import { toast } from "sonner";
import { History, Users as UsersIcon, Sparkles, ShieldCheck, Ban, Pause, Flag, MessageSquare, ShoppingBag, User as UserIcon, Radio, FileText, Tag, Crown, X, LifeBuoy, BadgeCheck, Video, Gauge, Bell, Trophy, Fingerprint, Store, Car, Rocket, Search, Clock } from "lucide-react";
import { SupportInbox } from "@/components/admin/SupportInbox";
import { OwnerTimesheetsPanel } from "@/components/admin/OwnerTimesheetsPanel";
import { OrderLookup } from "@/components/admin/OrderLookup";
import { OrderRequestsQueue } from "@/components/admin/OrderRequestsQueue";
import { OrderExceptionsQueue } from "@/components/admin/OrderExceptionsQueue";
import { OrderReturnsQueue } from "@/components/admin/OrderReturnsQueue";
import { ORDER_REQUEST_OPEN_STATUS } from "@/lib/orderRequests";
import { AccessAuditCenter } from "@/components/admin/AccessAuditCenter";
import { SellerBadgesAdmin } from "@/components/admin/SellerBadgesAdmin";
import { VerificationInbox } from "@/components/admin/VerificationInbox";
import { TutorialsAdmin } from "@/components/admin/TutorialsAdmin";
import { AuditLogsAdmin } from "@/components/admin/AuditLogsAdmin";
import { BetaInvitesAdmin } from "@/components/admin/BetaInvitesAdmin";
import { PlatformRevenueAdmin } from "@/components/admin/PlatformRevenueAdmin";
import { AdminVipQueue } from "@/components/admin/AdminVipQueue";
import { BuyerRiskQueue } from "@/components/admin/BuyerRiskQueue";
import { AdminUserSearch } from "@/components/admin/AdminUserSearch";
import { RestrictionForm } from "@/components/admin/RestrictionForm";
import { AdminReportsQueue } from "@/components/admin/AdminReportsQueue";
import { AdminDisputesQueue } from "@/components/admin/AdminDisputesQueue";
import { AdminAppealsQueue } from "@/components/admin/AdminAppealsQueue";
import { AdminEvidenceQueue } from "@/components/admin/AdminEvidenceQueue";
import { AdminAuditLog } from "@/components/admin/AdminAuditLog";
import { AdminRetainedContent } from "@/components/admin/AdminRetainedContent";
import { adminCreateConnectLoginLink } from "@/lib/stripe-connect.functions";
import { sendTestPush } from "@/lib/push.functions";
import { cancelOrderAction } from "@/lib/order-actions.functions";
import { DisputeThread } from "@/components/DisputeThread";
import { useRealtimeChannel } from "@/lib/realtime";
import { canOpenStaffTab, staffTier } from "@/lib/staffPortal";
import { StaffActivityDrawer } from "@/components/admin/StaffActivityDrawer";
import { UserActivityDrawer } from "@/components/admin/UserActivityDrawer";
import { FraudSecurityCenter } from "@/components/admin/FraudSecurityCenter";
import { staffSearchFn } from "@/lib/trustSafety.functions";

type Role = "owner" | "admin" | "moderator" | "support";
const ROLE_BADGES: Record<Role, string> = {
  owner: "bg-yellow-500/20 text-yellow-500",
  admin: "bg-primary/20 text-primary",
  moderator: "bg-blue-500/20 text-blue-500",
  support: "bg-emerald-500/20 text-emerald-500",
};

const REPORT_GROUPS = [
  { key: "all", label: "All", icon: Flag, types: [] as string[] },
  { key: "messages", label: "Chat / Messages", icon: MessageSquare, types: ["message"] },
  { key: "orders", label: "Orders", icon: ShoppingBag, types: ["order"] },
  { key: "users", label: "Users", icon: UserIcon, types: ["user"] },
  { key: "streams", label: "Streams", icon: Radio, types: ["stream"] },
  { key: "posts", label: "Posts", icon: FileText, types: ["post"] },
  { key: "listings", label: "Listings", icon: Tag, types: ["listing"] },
] as const;

type AdminTab = "timesheets" | "reports" | "support" | "lookup" | "verifications" | "orders" | "users" | "disputes" | "suspensions" | "roles" | "tutorials" | "audit" | "beta" | "revenue" | "buyer_risk" | "mod_users" | "mod_reports" | "mod_disputes" | "evidence" | "mod_audit" | "mod_content" | "names" | "vip" | "private_access" | "seller_badges" | "fraud_security" | "training";
const ADMIN_TABS: AdminTab[] = ["timesheets", "reports", "support", "lookup", "verifications", "orders", "users", "disputes", "suspensions", "roles", "tutorials", "audit", "beta", "revenue", "buyer_risk", "mod_users", "mod_reports", "mod_disputes", "evidence", "mod_audit", "mod_content", "names", "vip", "private_access", "seller_badges", "fraud_security", "training"];


export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [
    { title: "Management — PullBid Live" },
    { name: "description", content: "PullBid Live administration and platform health." },
    { property: "og:title", content: "Management — PullBid Live" },
    { property: "og:description", content: "Manage PullBid Live moderation and platform health." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: zodValidator(z.object({
    tab: z.string().optional(),
    filter: z.string().optional(),
    attention: z.string().optional(),
    page: z.number().optional(),
    member: z.string().optional(),
    q: z.string().optional(),
    ticket: z.string().optional(),
    report: z.string().optional(),
  })),
  component: AdminLayout,
});

function AdminLayout() {
  const matchRoute = useMatchRoute();
  return <>{matchRoute({ to: "/admin", fuzzy: false }) && <Admin />}<Outlet /></>;
}

function Admin() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const [myRoles, setMyRoles] = useState<Role[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [openSupport, setOpenSupport] = useState(0);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [pendingVerifications, setPendingVerifications] = useState(0);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [suspensions, setSuspensions] = useState<any[]>([]);
  // Current usernames for suspended accounts, resolved from each row's user_id (never the name stored on the row).
  const [suspensionNames, setSuspensionNames] = useState<Record<string, string>>({});
  const [suspensionNamesState, setSuspensionNamesState] = useState<"loading" | "ready" | "error">("loading");
  const [reports, setReports] = useState<any[]>([]);
  const [reportFilter, setReportFilter] = useState<typeof REPORT_GROUPS[number]["key"]>("all");
  const [reportStatus, setReportStatus] = useState<"open" | "all">("open");
  const [roles, setRoles] = useState<{ user_id: string; role: Role; username?: string; created_at?: string | null }[]>([]);
  const [rolesListState, setRolesListState] = useState<"loading" | "ready" | "error">("loading");
  const [profilesUnavailable, setProfilesUnavailable] = useState(false);
  const [activityFor, setActivityFor] = useState<{ user_id: string; role: Role; username?: string; created_at?: string | null } | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState<"all" | "requests" | "exceptions" | "returns">(search.filter === "all" ? "all" : search.filter === "exceptions" ? "exceptions" : search.filter === "returns" ? "returns" : "requests");
  const [orderSearch, setOrderSearch] = useState("");
  const orderPage = Math.max(1, Math.floor(search.page ?? 1));
  const [orderTotal, setOrderTotal] = useState<number | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [nameChanges, setNameChanges] = useState<any[]>([]);

  // Older links used "issues" for this view; they now open the unresolved help requests.
  useEffect(() => { if (search.filter === "all") setOrderFilter("all"); else if (search.filter === "exceptions") setOrderFilter("exceptions"); else if (search.filter === "returns") setOrderFilter("returns"); else if (search.filter === "issues" || search.filter === "requests") setOrderFilter("requests"); }, [search.filter]);

  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<any[]>([]);
  const [searchExtra, setSearchExtra] = useState<{ kind: string; orders: any[]; reports: any[] } | null>(null);
  const [activityUser, setActivityUser] = useState<string | null>(null);
  const runStaffSearch = useServerFn(staffSearchFn);
  const [signupStats, setSignupStats] = useState<{ total: number; last_24h: number; last_7d: number } | null>(null);
  const [recentSignups, setRecentSignups] = useState<any[]>([]);
  const [sendingTest, setSendingTest] = useState(false);
  const sendTestPushFn = useServerFn(sendTestPush);

  const isOwner = myRoles.includes("owner");
  const isAdmin = isOwner || myRoles.includes("admin");
  const isStaff = isAdmin || myRoles.includes("moderator") || myRoles.includes("support");
  const [mfaOk, setMfaOk] = useState(false);
  const [staffUnlocked, setStaffUnlocked] = useState(false);
  const canViewAdmin = isStaff && mfaOk;
  const dataEnabled = canViewAdmin && staffUnlocked;
  const tier = staffTier(myRoles);
  const can = (t: string) => canOpenStaffTab(myRoles, t);
  // The address decides what is on screen: no workspace chosen means the Dashboard; a workspace the role may not open is never shown.
  const shownTab: AdminTab | null = ADMIN_TABS.includes(search.tab as AdminTab) && can(search.tab as string) ? (search.tab as AdminTab) : null;
  const tab = shownTab as AdminTab;
  const navigate = Route.useNavigate();
  const setTab = (next: AdminTab) => void navigate({ search: { tab: next } });

  useEffect(() => {
    if (!user) { setRolesLoaded(true); return; }
    supabase.from("user_roles").select("role").eq("user_id", user.id)
      .then(({ data }) => {
        const mine = ((data || []) as any[]).map(r => r.role) as Role[];
        setMyRoles(mine); setRolesLoaded(true);
      });
  }, [user]);

  async function loadAll() {
    const [{ data: d }, { data: s }, { data: r }] = await Promise.all([
      supabase.from("disputes").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("user_suspensions").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("user_reports").select("*").order("created_at", { ascending: false }).limit(200),
    ]);
    setDisputes(d || []);
    setSuspensions(s || []);
    setReports(r || []);
    const suspendedIds = [...new Set((s || []).map((x: any) => x.user_id).filter(Boolean))] as string[];
    if (suspendedIds.length === 0) { setSuspensionNames({}); setSuspensionNamesState("ready"); return; }
    const { data: profs, error: profErr } = await supabase.from("profiles").select("id, username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", suspendedIds);
    if (profErr) { setSuspensionNamesState("error"); return; }
    setSuspensionNames(Object.fromEntries((profs || []).filter((p: any) => p.username).map((p: any) => [p.id, p.username])));
    setSuspensionNamesState("ready");
  }

  async function loadRoles() {
    setRolesListState("loading");
    const { data, error } = await supabase.from("user_roles").select("user_id, role, created_at");
    if (error) { setRolesListState("error"); return; }
    const list = (data || []) as { user_id: string; role: Role; created_at: string | null }[];
    if (list.length === 0) { setRoles([]); setProfilesUnavailable(false); setRolesListState("ready"); return; }
    // Profile links are resolved from each role's user_id, never from the typed/displayed name.
    const { data: profs, error: profErr } = await supabase.from("profiles").select("id, username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", [...new Set(list.map(r => r.user_id))]);
    setProfilesUnavailable(!!profErr);
    const map = new Map((profs || []).map((p: any) => [p.id, p.username]));
    setRoles(list.map(r => ({ ...r, username: map.get(r.user_id) })).sort((a, b) =>
      (["owner","admin","moderator","support"].indexOf(a.role) - ["owner","admin","moderator","support"].indexOf(b.role))
    ));
    setRolesListState("ready");
  }

  useEffect(() => { if (dataEnabled) loadAll(); }, [dataEnabled]);
  async function loadCounts() {
    const c = (q: any) => q.then((r: any) => r.count || 0);
    const [orders, issues, users, roles, susp, names, stores, modReports, tutorials, beta] = await Promise.all([
      c(supabase.from("orders").select("id", { head: true, count: "exact" })),
      c(supabase.from("order_cancellations").select("id", { head: true, count: "exact" }).eq("admin_requested", true).eq("status", ORDER_REQUEST_OPEN_STATUS)),
      c(supabase.from("profiles").select("id", { head: true, count: "exact" }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK)),
      c(supabase.from("user_roles").select("id", { head: true, count: "exact" })),
      c(supabase.from("user_suspensions").select("id", { head: true, count: "exact" }).eq("active", true)),
      c(supabase.from("username_history").select("id", { head: true, count: "exact" })),
      c(supabase.from("store_name_history").select("id", { head: true, count: "exact" })),
      c(supabase.from("moderation_reports").select("id", { head: true, count: "exact" }).in("status", ["open", "investigating", "escalated"])),
      c(supabase.from("tutorials").select("id", { head: true, count: "exact" })),
      c(supabase.from("beta_invites").select("id", { head: true, count: "exact" })),
    ]);
    setCounts({ orders, issues, users, roles, susp, names: names + stores, modReports, tutorials, beta });
  }
  useEffect(() => { if (dataEnabled) void loadCounts(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dataEnabled]);
  async function loadNameChanges() {
    const [{ data: u }, { data: st }] = await Promise.all([
      supabase.from("username_history").select("*").order("changed_at", { ascending: false }).limit(200),
      supabase.from("store_name_history").select("*").order("changed_at", { ascending: false }).limit(200),
    ]);
    const rows = [
      ...((u as any[]) || []).map((r) => ({ kind: "Username", user_id: r.user_id, old: r.old_username ? `@${r.old_username}` : "—", next: `@${r.new_username}`, at: r.changed_at, by: r.initiator_type })),
      ...((st as any[]) || []).map((r) => ({ kind: "Store name", user_id: r.seller_id, old: r.old_name || "(first set)", next: r.new_name || "(removed)", at: r.changed_at, by: r.changed_by === r.seller_id ? "user" : r.changed_by ? "admin" : "system" })),
    ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
    const ids = [...new Set(rows.map((r) => r.user_id))];
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("id, username, shop_name").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", ids);
      const m = new Map(((profs as any[]) || []).map((p) => [p.id, p]));
      rows.forEach((r: any) => { const p = m.get(r.user_id); r.username = p?.username ?? null; r.current = p ? `@${p.username}${p.shop_name ? ` · ${p.shop_name}` : ""}` : r.user_id.slice(0, 8); });
    }
    setNameChanges(rows);
  }
  useEffect(() => { if (dataEnabled && tab === "names") void loadNameChanges(); }, [dataEnabled, tab]);
  const refreshSupport = async () => {
    const { count } = await supabase
      .from("support_tickets")
      .select("id", { head: true, count: "exact" })
      .in("status", ["open", "pending"]);
    setOpenSupport(count || 0);
  };
  useEffect(() => { if (dataEnabled) refreshSupport(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dataEnabled]);
  useRealtimeChannel({ name: "admin-support-count", enabled: dataEnabled }, (ch) =>
    ch.on("postgres_changes" as any, { event: "*", schema: "public", table: "support_tickets" } as any, () => refreshSupport()));

  const refreshVerif = async () => {
    const { count } = await supabase
      .from("profiles")
      .select("id", { head: true, count: "exact" }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK)
      .in("verification_status", ["pending", "reverify_required"]);
    setPendingVerifications(count || 0);
  };
  useEffect(() => { if (dataEnabled) refreshVerif(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dataEnabled]);
  useRealtimeChannel({ name: "admin-verif-count", enabled: dataEnabled }, (ch) =>
    ch.on("postgres_changes" as any, { event: "*", schema: "public", table: "profiles" } as any, () => refreshVerif()));
  useEffect(() => { if (dataEnabled && isAdmin && tab === "roles") loadRoles(); }, [dataEnabled, isAdmin, tab]);
  useEffect(() => { if (dataEnabled && tab === "orders" && orderFilter === "all") loadOrders(); }, [dataEnabled, tab, orderFilter, orderSearch, orderPage]);
  useEffect(() => {
    if (!dataEnabled || !isAdmin) return;
    (supabase.rpc as any)("admin_get_signup_stats").then(({ data }: any) => {
      if (data && data[0]) setSignupStats(data[0]);
    });
    (supabase.rpc as any)("admin_list_recent_signups", { _limit: 50 }).then(({ data }: any) => {
      setRecentSignups((data as any[]) || []);
    });
  }, [dataEnabled, isAdmin]);

  
  async function loadOrders() {
    setOrdersLoading(true); setOrdersError("");
    try {
      const r = await readCountedPage<any>((from, to) => {
        let q = supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*", { count: "exact" }).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to);
        if (orderSearch.trim()) {
          const term = orderSearch.trim().replace(/[%,().]/g, " ");
          q = q.or(`order_number.ilike.%${term}%,title.ilike.%${term}%`);
        }
        return q;
      }, (orderPage - 1) * 150, 150);
      setOrders(r.rows); setOrderTotal(r.total);
    } catch { setOrders([]); setOrderTotal(null); setOrdersError("Orders could not be loaded. Please try again."); }
    finally { setOrdersLoading(false); }
  }

  async function searchUsers() {
    if (!userQuery.trim()) { setUserResults([]); setSearchExtra(null); return; }
    try {
      const r = await runStaffSearch({ data: { term: userQuery.trim() } });
      setUserResults(r.users as any[]);
      setSearchExtra({ kind: r.kind, orders: r.orders, reports: r.reports });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Search failed"); }
  }

  async function toggleLiveVerified(u: { id: string; username: string; live_verified?: boolean }) {
    const next = !u.live_verified;
    const { error } = await supabase.from("profiles").update({ live_verified: next }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq("id", u.id);
    if (error) return toast.error(error.message);
    toast.success(next ? `@${u.username} can now host & collab` : `Live access revoked for @${u.username}`);
    setUserResults((rs) => rs.map((r) => r.id === u.id ? { ...r, live_verified: next } : r));
  }

  async function quickSuspend(u: { id: string; username: string }, days: number, reason: string) {
    if (!reason) return;
    const expires_at = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { error } = await supabase.from("user_suspensions").insert({
      user_id: u.id, username: u.username,
      type: days > 0 ? "suspension" : "ban",
      reason, by_admin_id: user!.id, expires_at, active: true,
    });
    if (error) return toast.error(error.message);
    toast.success(days > 0 ? `Suspended @${u.username} for ${days}d` : `Banned @${u.username}`);
    loadAll();
  }

  async function updateReport(id: string, status: "reviewing" | "resolved" | "dismissed") {
    const note = status !== "reviewing" ? window.prompt(`Resolution note for ${status}:`) || "" : "";
    const { error } = await supabase.from("user_reports").update({
      status,
      resolution_note: note || null,
      resolved_by: user!.id,
      resolved_at: status === "reviewing" ? null : new Date().toISOString(),
    }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Updated");
    loadAll();
  }

  async function resolveDispute(id: string, status: "resolved" | "rejected" | "investigating" | "close") {
    const d = disputes.find((x) => x.id === id);
    const rpc = supabase.rpc as any;
    let error: { code?: string; message?: string } | null = null;
    if (status === "investigating") {
      if (d && isDisputeClosedForParties(d.status)) {
        const reason = window.prompt("Why is this dispute being reopened? (20+ characters)") || "";
        const scope = window.prompt("What will the investigation review? (20+ characters)") || "";
        if (!reason || !scope) return;
        ({ error } = await rpc("reopen_dispute_for_investigation", { p_dispute_id: id, p_reason: reason, p_scope: scope }));
      } else {
        ({ error } = await rpc("set_dispute_review_stage", { p_dispute_id: id, p_stage: "under_review", p_note: null, p_rebook_order_id: null }));
      }
    } else if (status === "close") {
      const reason = window.prompt("Formal closure reason (both parties must have finished or waived appeals):") || "";
      if (!reason) return;
      ({ error } = await rpc("close_dispute_formal", { p_dispute_id: id, p_closure_reason: reason }));
    } else {
      const plan = planLifecycleTransition(status === "resolved" ? "resolved_refund" : "rejected", !!d?.initial_decision_recorded);
      if (plan.kind === "decision") {
        const summary = window.prompt(`Initial decision (${plan.outcome.replace(/_/g, " ")}). Explain it to both parties (20+ characters). Both sides keep their appeal rights.`) || "";
        if (!summary) return;
        ({ error } = await rpc("record_initial_dispute_decision", { p_dispute_id: id, p_outcome: plan.outcome, p_summary: summary }));
        if (!error) void announceEventFn({ data: { event: "dispute_decision", disputeId: id } }).catch(() => {});
        if (!error) ({ error } = await rpc("set_dispute_review_stage", { p_dispute_id: id, p_stage: plan.stage, p_note: null, p_rebook_order_id: null }));
      } else if (plan.kind === "stage") {
        ({ error } = await rpc("set_dispute_review_stage", { p_dispute_id: id, p_stage: plan.stage, p_note: null, p_rebook_order_id: null }));
      }
    }
    if (isMissingRpc(error) && status !== "close") {
      // Pre-V7 database only: legacy behaviour until the dispute migration is applied.
      const note = status === "resolved" || status === "rejected" ? window.prompt(`Resolution note for ${status}:`) || "" : "";
      ({ error } = await supabase.from("disputes").update({
        status, resolution_note: note || null,
        resolved_by: user!.id, resolved_at: new Date().toISOString(),
      }).eq("id", id));
    }
    if (error) return toast.error(error.message ?? "Failed");
    toast.success("Updated");
    loadAll();
  }

  async function lift(id: string) {
    const { error } = await supabase.from("user_suspensions").update({ active: false }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Lifted");
    loadAll();
  }

  async function cancelOrder(o: any) {
    if (!window.confirm(`Cancel order "${o.title}"?`)) return;
    try {
      await cancelOrderServer({ data: { orderId: o.id } });
    } catch (error: any) {
      return toast.error(error?.message ?? "Unable to cancel order");
    }
    toast.success("Order cancelled");
    loadOrders();
  }

  async function markRefunded(o: any) {
    const reason = window.prompt("Refund note (optional):") ?? "";
    const { data: changed, error } = await supabase.from("orders").update({
      status: "refunded", payment_status: "refunded",
      refunded_amount: o.amount, admin_note: reason || null,
    } as any).eq("id", o.id).select("id");
    if (error) return toast.error(error.message);
    // The database does not let the portal mark an order refunded; saying "Marked refunded" here was untrue.
    if (!changed?.length) return toast.error("Not changed. The portal cannot mark an order refunded, and no refund was sent to the buyer.");
    toast.success("Marked refunded");
    loadOrders();
  }

  // The approved exception to the label lock: one reprint, 30 minutes, recorded, never on the staff member's own order.
  async function authorizeLabelReprint(o: any) {
    const reason = window.prompt("Why does this seller need the locked label again? (required, recorded)") ?? "";
    if (reason.trim().length < 3) return toast.error("Not authorized. A short reason is required.");
    const { data, error } = await (supabase as any).rpc("staff_authorize_label_reprint", { _order: o.id, _reason: reason.trim() });
    if (error) return toast.error(error.code === "PGRST202" ? "Label reprint authorization is not available yet." : error.message);
    toast.success(`Reprint authorized until ${new Date(String(data)).toLocaleTimeString()}. The seller was told; it opens once.`);
  }

  async function removeFromStream(o: any) {
    if (!o.stream_id) return toast.error("Not tied to a stream");
    if (!window.confirm("Remove this order from its stream?")) return;
    const { data: changed, error } = await supabase.from("orders").update({ stream_id: null }).eq("id", o.id).select("id");
    if (error) return toast.error(error.message);
    if (!changed?.length) return toast.error("Not changed. The portal cannot remove an order from its show.");
    toast.success("Removed from stream");
    loadOrders();
  }

  async function quickBanFromOrder(o: any, who: "buyer" | "seller") {
    const targetId = who === "buyer" ? o.buyer_id : o.seller_id;
    const { data: prof } = await supabase.from("profiles").select("username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq("id", targetId).maybeSingle();
    const username = (prof as any)?.username || targetId.slice(0, 8);
    const reason = window.prompt(`Reason for banning ${who} @${username}?`);
    if (!reason) return;
    await quickSuspend({ id: targetId, username }, 0, reason);
  }

  const openSellerStripe = useServerFn(adminCreateConnectLoginLink);
  const cancelOrderServer = useServerFn(cancelOrderAction);
  async function manageSellerPayouts(sellerId: string) {
    try {
      const { url } = await openSellerStripe({ data: { sellerId } });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      toast.error(e.message ?? "Could not open seller's Stripe dashboard");
    }
  }


  // Signed out: a plain sign-in prompt, never the portal frame, its menus or its counts.
  if (!user) return <main data-testid="admin-signed-out" className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-3 p-6 text-center">
    <h1 className="text-lg font-bold">Staff sign-in required</h1>
    <p className="text-sm text-muted-foreground">This area is for authorized PullBid Live staff.</p>
    <Link to="/auth" search={{ returnTo: "/admin" }} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Sign in</Link>
    <Link to="/" className="text-sm text-muted-foreground underline">Back to PullBid Live</Link>
  </main>;
  if (!rolesLoaded) return <AppShell><div className="p-8 text-center text-sm text-muted-foreground">Loading…</div></AppShell>;
  if (isStaff && !mfaOk) return (
    <AppShell><div className="p-6"><StaffPortalTwoStep onVerified={() => setMfaOk(true)} /></div></AppShell>
  );
  if (!canViewAdmin) return (
    <AppShell><div className="p-8 text-center">
      <p className="text-sm text-muted-foreground">Admin access required.</p>
      <Link to="/" className="mt-4 inline-block text-xs text-primary">Go home</Link>
    </div></AppShell>
  );

  return (
    <AppShell><StaffCodeGate onUnlockedChange={setStaffUnlocked}>
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-4 lg:px-8">
        {!shownTab && <ManagementDashboard roles={myRoles} openReports={reports.filter(r => r.status === "open").length} openSupport={openSupport} openDisputes={disputes.filter(d => d.status === "open").length}
          pendingVerifications={pendingVerifications} counts={counts} signups={signupStats} />}
        {shownTab === "training" && <StaffTrainingCenter roles={myRoles} />}
        {isAdmin && shownTab === "users" && (
          <div className="pb-panel p-3 ring-1 ring-border/60">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold">Test push notification</p>
                <p className="text-[11px] text-muted-foreground">Sends a push to your own devices to verify delivery.</p>
              </div>
              <button
                onClick={async () => {
                  setSendingTest(true);
                  try {
                    const r: any = await sendTestPushFn({ data: {} });
                    if (r?.ok) toast.success(`Test push sent (${r.sent} device${r.sent === 1 ? "" : "s"})`);
                    else toast.error(r?.error === "FORBIDDEN" ? "Not allowed" : "Push unavailable");
                  } catch {
                    toast.error("Failed to send test push");
                  } finally {
                    setSendingTest(false);
                  }
                }}
                disabled={sendingTest}
                className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                {sendingTest ? "Sending…" : "Send test"}
              </button>
            </div>
          </div>
        )}

        {tab === "names" && (
          <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-border">
            <div className="flex items-center justify-between border-b border-border p-4">
              <div>
                <p className="text-sm font-extrabold">Username & store name history</p>
                <p className="text-[11px] text-muted-foreground">Every assignment and change with exact date and time. Names are locked for 60 days after a report or review.</p>
              </div>
              <button onClick={() => void loadNameChanges()} className="rounded-full bg-muted px-3 py-1 text-[11px] font-bold">Refresh</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                  <tr><th className="p-3">When</th><th className="p-3">Type</th><th className="p-3">From</th><th className="p-3">To</th><th className="p-3">Current account</th><th className="p-3">Changed by</th></tr>
                </thead>
                <tbody>
                  <PagedRecords rows={nameChanges} as="tr" label="name changes">{(page) => page.map((r, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="p-3 whitespace-nowrap tabular-nums">{new Date(r.at).toLocaleString()}</td>
                      <td className="p-3"><span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{r.kind}</span></td>
                      <td className="p-3 text-muted-foreground line-through">{r.old}</td>
                      <td className="p-3 font-bold">{r.next}</td>
                      <td className="p-3">{r.username ? <Link to="/@{$username}" params={{ username: r.username }} className="text-primary hover:underline">{r.current}</Link> : <span className="text-muted-foreground">{r.current}</span>}</td>
                      <td className="p-3 capitalize">{r.by}</td>
                    </tr>
                  ))}</PagedRecords>
                  {nameChanges.length === 0 && <tr><td colSpan={6} className="p-10 text-center text-muted-foreground">No name changes recorded yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {can("reports") && tab === "reports" && (() => {
          const group = REPORT_GROUPS.find(g => g.key === reportFilter)!;
          const filtered = reports.filter(r =>
            (group.types.length === 0 || (group.types as readonly string[]).includes(r.target_type)) &&
            (reportStatus === "all" || r.status === "open")
          );
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {REPORT_GROUPS.map(g => {
                  const Icon = g.icon;
                  const count = g.types.length === 0 ? reports.length : reports.filter(r => (g.types as readonly string[]).includes(r.target_type)).length;
                  return (
                    <button key={g.key} onClick={() => setReportFilter(g.key)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${reportFilter === g.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                      <Icon className="h-3 w-3" /> {g.label} ({count})
                    </button>
                  );
                })}
                <button onClick={() => setReportStatus(reportStatus === "open" ? "all" : "open")}
                  className="ml-auto rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold">
                  {reportStatus === "open" ? "Showing: open" : "Showing: all"}
                </button>
              </div>
              <PagedRecords rows={filtered} as="div" label="reports">{(page) => page.map(r => (
                <div key={r.id} className="pb-panel p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold truncate">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground mr-1.5">{r.target_type}</span>
                      @{r.reporter_username} → {r.target_label || r.target_id || "—"}
                    </p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${r.status === "open" ? "bg-destructive/20 text-destructive" : "bg-muted text-muted-foreground"}`}>{r.status}</span>
                  </div>
                  <p className="mt-1 text-[11px] font-semibold text-muted-foreground">Category: {r.category}</p>
                  <p className="mt-1 text-xs whitespace-pre-wrap">{r.reason}</p>
                  {r.resolution_note && <p className="mt-1 rounded bg-muted/50 p-2 text-[11px]">{r.resolution_note}</p>}
                  <p className="mt-1 text-[10px] text-muted-foreground">{new Date(r.created_at).toLocaleString()}</p>
                  {r.status !== "resolved" && r.status !== "dismissed" && (
                    <div className="mt-2 flex gap-2">
                      <button onClick={() => updateReport(r.id, "reviewing")} className="rounded-lg bg-blue-500/20 px-3 py-1 text-[10px] font-bold text-blue-500">Review</button>
                      <button onClick={() => updateReport(r.id, "resolved")} className="rounded-lg bg-primary px-3 py-1 text-[10px] font-bold text-primary-foreground">Resolve</button>
                      <button onClick={() => updateReport(r.id, "dismissed")} className="rounded-lg bg-destructive/20 px-3 py-1 text-[10px] font-bold text-destructive">Dismiss</button>
                    </div>
                  )}
                </div>
              ))}</PagedRecords>
              {filtered.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No reports.</p>}
            </div>
          );
        })()}

        {can(tab) && tab === "support" && <SupportInbox key={`${search.ticket ?? ""}|${search.member ?? ""}`} canModerate={isAdmin || myRoles.includes("moderator")} {...(search.ticket ? { initialTicket: search.ticket } : {})} {...(search.member ? { initialMember: search.member } : {})} />}

        {can(tab) && tab === "lookup" && <OrderLookup key={search.q ?? ""} {...(search.q ? { initial: search.q } : {})} />}

        {can(tab) && tab === "verifications" && <VerificationInbox />}

        {can(tab) && tab === "orders" && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => { setOrderFilter("requests"); void navigate({ search: prev => ({ ...prev, filter: "requests", page: 1 }) }); }} aria-pressed={orderFilter === "requests"} className={`rounded-full px-3 py-1 text-[11px] font-bold ${orderFilter === "requests" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>Help requests</button>
              <button onClick={() => { setOrderFilter("exceptions"); void navigate({ search: prev => ({ ...prev, filter: "exceptions", page: 1 }) }); }} aria-pressed={orderFilter === "exceptions"} className={`rounded-full px-3 py-1 text-[11px] font-bold ${orderFilter === "exceptions" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>Overdue and refunds due</button>
              <button onClick={() => { setOrderFilter("returns"); void navigate({ search: prev => ({ ...prev, filter: "returns", page: 1 }) }); }} aria-pressed={orderFilter === "returns"} className={`rounded-full px-3 py-1 text-[11px] font-bold ${orderFilter === "returns" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>Return reviews</button>
              <button onClick={() => { setOrderFilter("all"); void navigate({ search: prev => ({ ...prev, filter: "all", page: 1 }) }); }} aria-pressed={orderFilter === "all"} className={`rounded-full px-3 py-1 text-[11px] font-bold ${orderFilter === "all" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>All orders</button>
              {orderFilter === "all" && <>
              <input
                value={orderSearch}
                onChange={(e) => { setOrderSearch(e.target.value); void navigate({ search: prev => ({ ...prev, page: 1 }) }); }}
                placeholder="Search order # or title…"
                className="min-w-[180px] flex-1 rounded-full bg-muted px-3 py-1 text-[11px] outline-none"
              />
              <span className="ml-auto self-center text-[10px] text-muted-foreground">{orders.length} shown · {orderTotal ?? "—"} matching</span>
              </>}
            </div>
            {orderFilter === "requests" && <OrderRequestsQueue canDecide={isAdmin} />}
            {orderFilter === "exceptions" && <OrderExceptionsQueue canDecide={isAdmin} />}
            {orderFilter === "returns" && <OrderReturnsQueue canDecide={isAdmin} />}
            {orderFilter === "all" && <>
            {ordersLoading && <p role="status">Loading orders…</p>}
            {ordersError && <p role="alert" className="text-sm text-destructive">{ordersError}</p>}
            <ManagementPagination page={orderPage} pages={Math.max(1, Math.ceil((orderTotal ?? 0) / 150))} onPage={(page) => { void navigate({ search: prev => ({ ...prev, page }) }); }} />
            {orders.map((o) => (
              <div key={o.id} className="pb-panel p-3">
                <div className="flex items-start gap-3">
                  {o.item_image_url && <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {o.order_number && (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">{o.order_number}</span>
                      )}
                      <p className="truncate text-xs font-bold">{o.title}</p>
                    </div>
                    <p className="text-[10px] text-muted-foreground">${Number(o.amount).toFixed(2)} · {o.status} · {o.payment_status}</p>
                    <p className="text-[10px] text-muted-foreground">Buyer: {o.buyer_id.slice(0,8)} · Seller: {o.seller_id.slice(0,8)}</p>
                    <p className="text-[10px] text-muted-foreground">{new Date(o.created_at).toLocaleString()}</p>
                  </div>
                </div>
                {isAdmin && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button onClick={() => cancelOrder(o)} className="rounded-lg bg-muted px-2 py-1 text-[10px] font-bold">Cancel</button>
                    <button onClick={() => markRefunded(o)} className="rounded-lg bg-blue-500/20 px-2 py-1 text-[10px] font-bold text-blue-500">Refund</button>
                    {o.stream_id && (
                      <button onClick={() => removeFromStream(o)} className="rounded-lg bg-amber-500/20 px-2 py-1 text-[10px] font-bold text-amber-500">Remove from stream</button>
                    )}
                    <button onClick={() => quickBanFromOrder(o, "buyer")} className="rounded-lg bg-destructive/20 px-2 py-1 text-[10px] font-bold text-destructive">Ban buyer</button>
                    <button onClick={() => quickBanFromOrder(o, "seller")} className="rounded-lg bg-destructive/20 px-2 py-1 text-[10px] font-bold text-destructive">Ban seller</button>
                    <button onClick={() => manageSellerPayouts(o.seller_id)} className="rounded-lg bg-primary/20 px-2 py-1 text-[10px] font-bold text-primary">Manage seller payouts</button>
                    {labelReprintEligible(o) && hasShippingLabel(o) && (
                      <button data-testid="authorize-label-reprint" onClick={() => authorizeLabelReprint(o)} className="rounded-lg bg-muted px-2 py-1 text-[10px] font-bold">Authorize label reprint</button>
                    )}
                    {o.stream_id && (
                      <Link to="/shows/$id" params={{ id: o.stream_id }} className="rounded-lg bg-muted px-2 py-1 text-[10px] font-bold">Open stream</Link>
                    )}
                  </div>
                )}
              </div>
            ))}
            {orders.length === 0 && !ordersLoading && <p className="py-12 text-center text-sm text-muted-foreground">No orders.</p>}
            </>}
          </div>
        )}

        {tab === "users" && isAdmin && (
          <div className="space-y-3">
            {signupStats && (
              <div className="grid grid-cols-3 gap-2">
                <div className="pb-panel p-3 text-center">
                  <p className="text-[10px] uppercase text-muted-foreground">Total signups</p>
                  <p className="text-xl font-bold">{signupStats.total}</p>
                </div>
                <div className="pb-panel p-3 text-center">
                  <p className="text-[10px] uppercase text-muted-foreground">Last 24h</p>
                  <p className="text-xl font-bold text-primary">{signupStats.last_24h}</p>
                </div>
                <div className="pb-panel p-3 text-center">
                  <p className="text-[10px] uppercase text-muted-foreground">Last 7d</p>
                  <p className="text-xl font-bold">{signupStats.last_7d}</p>
                </div>
              </div>
            )}
            <div className="pb-panel p-3 space-y-2">
              <p className="flex items-center gap-2 text-sm font-bold"><UserIcon className="h-4 w-4" /> Find a user</p>
              <div className="flex gap-2">
                <input value={userQuery} onChange={(e) => setUserQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && searchUsers()}
                  placeholder="Username, order # (or last 4), date YYYY-MM-DD, or report/user ID"
                  className="flex-1 rounded-lg bg-input px-3 py-2 text-xs outline-none" />
                <button onClick={searchUsers} className="rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground">Search</button>
              </div>
            </div>
            {!userQuery && recentSignups.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase text-muted-foreground">Recent signups</p>
                <div className="space-y-2">
                  <PagedRecords rows={recentSignups} as="div" label="members">{(page) => page.map((u) => (
                    <div key={u.id} className="flex items-center gap-2 pb-panel p-2.5">
                      {u.avatar_url ? <StorageImage src={u.avatar_url} className="h-8 w-8 rounded-full object-cover" alt="" /> : <div className="h-8 w-8 rounded-full bg-muted" />}
                      <div className="min-w-0 flex-1">
                        <Link to="/@{$username}" params={{ username: u.username }} className="block truncate text-xs font-bold hover:text-primary">@{u.username}</Link>
                        <p className="text-[10px] text-muted-foreground">
                          {u.is_seller ? "Seller" : "Buyer"} · {new Date(u.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <button onClick={() => setActivityUser(u.id)}
                        className="rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Activity</button>
                    </div>
                  ))}</PagedRecords>
                </div>
              </div>
            )}
            <PagedRecords rows={userResults} as="div" label="members">{(page) => page.map((u) => {
              const activeSusp = suspensions.find((s) => s.user_id === u.id && s.active);
              return (
                <div key={u.id} className="pb-panel p-3">
                  <div className="flex items-center gap-2">
                    {u.avatar_url && <StorageImage src={u.avatar_url} className="h-8 w-8 rounded-full object-cover" alt="" />}
                    <div className="min-w-0 flex-1">
                      <Link to="/@{$username}" params={{ username: u.username }} className="block truncate text-xs font-bold hover:text-primary">@{u.username}</Link>
                      <p className="text-[10px] text-muted-foreground">
                        {u.is_seller ? "Seller" : "Buyer"} · joined {new Date(u.created_at).toLocaleDateString()}
                        {activeSusp && <span className="ml-2 rounded-full bg-destructive/20 px-1.5 py-0.5 font-bold text-destructive">{activeSusp.type}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button onClick={() => setActivityUser(u.id)} className="rounded-lg bg-primary/15 px-3 py-1 text-[10px] font-bold text-primary">Activity</button>
                    <Link to="/seller/$username" params={{ username: u.username }} className="rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Store</Link>
                    {!activeSusp && (
                      <>
                        <button onClick={() => quickSuspend(u, 1, window.prompt("Reason for 1-day suspension?") || "")}
                          className="rounded-lg bg-yellow-500/20 px-3 py-1 text-[10px] font-bold text-yellow-500">Suspend 1d</button>
                        <button onClick={() => quickSuspend(u, 7, window.prompt("Reason for 7-day suspension?") || "")}
                          className="rounded-lg bg-orange-500/20 px-3 py-1 text-[10px] font-bold text-orange-500">Suspend 7d</button>
                        <button onClick={() => quickSuspend(u, 0, window.prompt("Reason for permanent ban?") || "")}
                          className="rounded-lg bg-destructive/20 px-3 py-1 text-[10px] font-bold text-destructive">Ban</button>
                      </>
                    )}
                    <button onClick={() => toggleLiveVerified(u)}
                      className={`rounded-lg px-3 py-1 text-[10px] font-bold ${u.live_verified ? "bg-primary/20 text-primary" : "bg-muted"}`}>
                      {u.live_verified ? "✓ Live verified" : "Verify for live"}
                    </button>
                    {activeSusp && (
                      <button onClick={() => lift(activeSusp.id)} className="rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Lift {activeSusp.type}</button>
                    )}
                  </div>
                </div>
              );
            })}</PagedRecords>
            {searchExtra && searchExtra.orders.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-muted-foreground">Orders</p>
                {searchExtra.orders.map((o) => (
                  <div key={o.id} className="pb-panel p-2.5 text-xs">
                    <p className="font-bold">{o.orderNumber} · {o.title} · ${Number(o.amount).toFixed(2)}</p>
                    <p className="text-[10px] text-muted-foreground">{o.status} · {new Date(o.createdAt).toLocaleString()} · buyer {o.buyer ? `@${o.buyer}` : "—"} · seller {o.seller ? `@${o.seller}` : "—"}</p>
                  </div>
                ))}
              </div>
            )}
            {searchExtra && searchExtra.reports.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-muted-foreground">Reports</p>
                {searchExtra.reports.map((r) => (
                  <div key={r.id} className="pb-panel p-2.5 text-xs">
                    <p className="font-bold">{r.category} · {r.status}</p>
                    <p className="text-[10px] text-muted-foreground">{new Date(r.createdAt).toLocaleString()} · about {r.subject ? `@${r.subject}` : "—"} · by {r.reporter ? `@${r.reporter}` : "—"}</p>
                  </div>
                ))}
              </div>
            )}
            {userQuery && searchExtra && userResults.length === 0 && searchExtra.orders.length === 0 && searchExtra.reports.length === 0 && <p className="py-8 text-center text-xs text-muted-foreground">Nothing matched.</p>}
            <UserActivityDrawer userId={activityUser} onOpenChange={(o) => !o && setActivityUser(null)} />
          </div>
        )}

        {can("disputes") && tab === "disputes" && (
          <div className="space-y-2">
            <PagedRecords rows={disputes} as="div" label="disputes">{(page) => page.map((d) => (
              <AdminDisputeRow
                key={d.id}
                d={d}
                onResolve={resolveDispute}
                onRefund={async (orderId) => {
                  const { data: o } = await supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*").eq("id", orderId).maybeSingle();
                  if (o) await markRefunded(o);
                }}
                onCancelOrder={async (orderId) => {
                  const { data: o } = await supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*").eq("id", orderId).maybeSingle();
                  if (o) await cancelOrder(o);
                }}
                onBan={async (uid) => {
                  const { data: prof } = await supabase.from("profiles").select("username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq("id", uid).maybeSingle();
                  const username = (prof as any)?.username || uid.slice(0, 8);
                  const reason = window.prompt(`Reason for banning @${username}?`);
                  if (!reason) return;
                  await quickSuspend({ id: uid, username }, 0, reason);
                }}
              />
            ))}</PagedRecords>
            {disputes.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No disputes.</p>}
          </div>
        )}

        {tab === "suspensions" && (
          <>
            <RestrictionForm key={search.member ?? ""} {...(search.member ? { memberId: search.member } : {})} actorId={user!.id} onDone={loadAll} />
            <div className="space-y-2">
              <PagedRecords rows={suspensions} as="div" label="restrictions">{(page) => page.map((s) => { const currentName = suspensionNames[s.user_id]; return (
                <div key={s.id} className="pb-panel p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-bold">
                      {currentName ? (
                        <Link to="/@{$username}" params={{ username: currentName }} aria-label={`Open @${currentName}'s profile`}
                          className="text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:text-primary hover:decoration-primary focus-visible:text-primary">
                          @{currentName}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground" title={s.user_id}>
                          @{s.username} · {suspensionNamesState === "loading" ? "Loading profile…" : suspensionNamesState === "error" ? "Profile couldn't load" : "No profile found"}
                        </span>
                      )} — {s.type}
                    </p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${s.active ? "bg-destructive/20 text-destructive" : "bg-muted text-muted-foreground"}`}>
                      {s.active ? "active" : "lifted"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{s.reason}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {s.expires_at ? `Until ${new Date(s.expires_at).toLocaleString()}` : "Permanent"}
                  </p>
                  {s.active && <button onClick={() => lift(s.id)} className="mt-2 rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Lift</button>}
                </div>
              ); })}</PagedRecords>
            </div>
          </>
        )}

        {tab === "roles" && isAdmin && (
          <div className="space-y-3">
            <TeamDirectory rows={roles} state={rolesListState} viewer={{ id: user.id, roles: myRoles }} suspendedIds={new Set(suspensions.filter((x: any) => x.active && (!x.expires_at || Date.parse(x.expires_at) > Date.now())).map((x: any) => x.user_id))}
              onChanged={() => void loadRoles()} onActivity={(r) => setActivityFor(r as typeof activityFor)} onTimesheet={(id) => { setSheetFor(id); setTab("timesheets"); }} onRetry={() => void loadRoles()} />
            <div>
              <StaffActivityDrawer staff={activityFor} onOpenChange={(o) => { if (!o) setActivityFor(null); }} />
            </div>
            {isOwner && <OwnerTimesheetsPanel compact onOpenFull={() => setTab("timesheets")} />}
          </div>
        )}

        {tab === "timesheets" && isOwner && <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-black">Staff Time Tracking</h2><Link to="/admin/timesheet" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground"><Clock className="h-4 w-4" />My timesheet and clock</Link></div>
          <OwnerTimesheetsPanel key={sheetFor ?? "team"} {...(sheetFor ? { initialStaff: sheetFor } : {})} />
        </div>}
        {tab === "tutorials" && isAdmin && <TutorialsAdmin />}
        {tab === "audit" && isAdmin && <AuditLogsAdmin />}
        {tab === "beta" && isAdmin && <BetaInvitesAdmin />}
        {tab === "revenue" && isOwner && <PlatformRevenueAdmin />}
        {tab === "private_access" && isOwner && <AccessAuditCenter />}
        {tab === "seller_badges" && (isOwner || isAdmin) && <SellerBadgesAdmin key={search.member ?? ""} {...(search.member ? { initialSeller: search.member } : {})} />}
        {tab === "vip" && isAdmin && <AdminVipQueue />}
        {tab === "buyer_risk" && isAdmin && <BuyerRiskQueue />}
        {tab === "fraud_security" && isAdmin && <FraudSecurityCenter />}
        {tab === "mod_users" && isAdmin && <AdminUserSearch key={search.member ?? ""} {...(search.member ? { initialId: search.member } : {})} />}
        {tab === "mod_reports" && can("mod_reports") && <AdminReportsQueue openOnly={search.attention === "open"} key={`${search.report ?? ""}|${search.attention ?? ""}`} {...(search.report ? { initialReport: search.report } : {})} />}
        {tab === "mod_disputes" && isAdmin && <><AdminAppealsQueue /><AdminDisputesQueue openOnly={search.attention === "open"} key={search.attention ?? ""} /></>}
        {tab === "evidence" && isAdmin && <AdminEvidenceQueue />}
        {tab === "mod_audit" && isAdmin && <AdminAuditLog />}
        {tab === "mod_content" && isAdmin && <AdminRetainedContent />}
      </div>
    </StaffCodeGate></AppShell>
  );
}

function AdminDisputeRow({
  d, onResolve, onRefund, onCancelOrder, onBan,
}: {
  d: any;
  onResolve: (id: string, status: "resolved" | "rejected" | "investigating" | "close") => void;
  onRefund: (orderId: string) => void | Promise<void>;
  onCancelOrder: (orderId: string) => void | Promise<void>;
  onBan: (userId: string) => void | Promise<void>;
}) {
  const [order, setOrder] = useState<any | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!d.order_id) return;
    supabase.from("orders")
      .select("id, title, amount, payment_status, status, buyer_id, seller_id, stream_id")
      .eq("id", d.order_id)
      .maybeSingle()
      .then(({ data }) => setOrder(data));
  }, [d.order_id]);

  const closed = isDisputeClosedForParties(d.status);

  return (
    <div className="pb-panel p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold">@{d.reporter_username} — {d.reason}</p>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
          d.status === "open" ? "bg-yellow-500/20 text-yellow-600" :
          d.status === "investigating" ? "bg-blue-500/20 text-blue-500" :
          d.status === "resolved" ? "bg-primary/20 text-primary" :
          "bg-destructive/20 text-destructive"
        }`}>{d.status}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{d.description}</p>
      {order && (
        <div className="mt-2 rounded-lg bg-muted/40 p-2 text-[11px]">
          <p className="font-semibold">Order: {order.title} — ${Number(order.amount).toFixed(2)} · {order.payment_status} / {order.status}</p>
          <p className="text-muted-foreground">Buyer {order.buyer_id.slice(0,8)} · Seller {order.seller_id.slice(0,8)}{order.stream_id ? ` · Stream ${order.stream_id.slice(0,8)}` : ""}</p>
          {!closed && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {order.payment_status === "paid" && (
                <button onClick={() => onRefund(order.id)} className="rounded-lg bg-blue-500/20 px-2 py-1 text-[10px] font-bold text-blue-500">Refund</button>
              )}
              {order.status !== "cancelled" && (
                <button onClick={() => onCancelOrder(order.id)} className="rounded-lg bg-muted px-2 py-1 text-[10px] font-bold">Cancel order</button>
              )}
              <button onClick={() => onBan(order.buyer_id)} className="rounded-lg bg-destructive/20 px-2 py-1 text-[10px] font-bold text-destructive">Ban buyer</button>
              <button onClick={() => onBan(order.seller_id)} className="rounded-lg bg-destructive/20 px-2 py-1 text-[10px] font-bold text-destructive">Ban seller</button>
            </div>
          )}
        </div>
      )}
      {d.order_id && !order && <p className="mt-1 text-[10px] text-muted-foreground">Order: {d.order_id}</p>}
      {d.resolution_note && <p className="mt-1 rounded bg-muted/50 p-2 text-[11px]"><strong>Resolution:</strong> {d.resolution_note}</p>}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {!closed && (
          <>
            <button onClick={() => onResolve(d.id, "investigating")} className="rounded-lg bg-blue-500/20 px-3 py-1 text-[10px] font-bold text-blue-500">Investigate</button>
            {!d.initial_decision_recorded ? (
              <>
                <button onClick={() => onResolve(d.id, "resolved")} className="rounded-lg bg-primary px-3 py-1 text-[10px] font-bold text-primary-foreground">Resolve</button>
                <button onClick={() => onResolve(d.id, "rejected")} className="rounded-lg bg-destructive/20 px-3 py-1 text-[10px] font-bold text-destructive">Reject</button>
              </>
            ) : (
              <button onClick={() => onResolve(d.id, "close")} className="rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Formal close</button>
            )}
          </>
        )}
        {closed && d.status === "closed" && (
          <button onClick={() => onResolve(d.id, "investigating")} className="rounded-lg bg-blue-500/20 px-3 py-1 text-[10px] font-bold text-blue-500">Reopen investigation</button>
        )}
        <button onClick={() => setOpen((v) => !v)} className="ml-auto rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">
          {open ? "Hide thread" : "Open thread"}
        </button>
      </div>

      {open && <DisputeThread disputeId={d.id} allowEvidence={false} />}
    </div>
  );
}
