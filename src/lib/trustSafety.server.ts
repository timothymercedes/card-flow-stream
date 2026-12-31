import { exactUsernamePattern } from "./vaultPublic";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ALERT_PAGE_SIZE, openTotals, sessionForEvent, summariseAccounts, type AlertKind, type AlertRow, type SecurityEvent } from "./signInAlerts";
import { riskScore, SIGNAL_WEIGHTS, type RiskSignal, type RiskTier, classifySearch } from "./trustRisk";

export type ScoredUser = { userId: string; username: string; avatarUrl: string | null; isSeller: boolean; joined: string; score: number; tier: RiskTier; factors: Record<string, number>; signalCount: number };

const db = supabaseAdmin as any;

export async function assertOwnerOrAdmin(userId: string) {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["admin", "owner"]);
  if (!data?.length) throw new Error("forbidden");
}

async function logView(adminId: string, action: string, subjectUserId: string | null, reason?: string) {
  await db.from("admin_action_log").insert({ admin_id: adminId, action, target_table: "profiles", target_id: subjectUserId, subject_user_id: subjectUserId, reason: reason ?? null }).then(() => undefined, () => undefined);
}

/** Collect raw risk signals for many users at once (bounded reads). */
export async function collectSignals(ids: string[]): Promise<Map<string, RiskSignal[]>> {
  const out = new Map<string, RiskSignal[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const [ff, brs, holds, restr, reps, disp, susp, abuse] = await Promise.all([
    db.from("fraud_flags").select("user_id,severity,created_at,resolved_at").in("user_id", ids).gte("created_at", since).limit(2000),
    db.from("buyer_risk_signals").select("user_id,kind,severity_weight,created_at").in("user_id", ids).gte("created_at", since).limit(2000),
    db.from("account_holds").select("user_id,status,created_at").in("user_id", ids).eq("status", "active").limit(500),
    db.from("buyer_restrictions").select("user_id,kind,created_at").in("user_id", ids).eq("active", true).limit(500),
    db.from("moderation_reports").select("subject_user_id,status,category,created_at").in("subject_user_id", ids).neq("category", "staff_conduct").gte("created_at", since).limit(2000),
    db.from("disputes").select("reported_user_id,created_at").in("reported_user_id", ids).gte("created_at", since).limit(2000),
    db.from("user_suspensions").select("user_id,created_at").in("user_id", ids).eq("active", true).limit(500),
    db.from("offer_abuse_events").select("user_id,event_type,created_at").in("user_id", ids).gte("created_at", since).limit(2000),
  ]);
  const push = (id: string, s: RiskSignal) => out.get(id)?.push(s);
  for (const r of ff.data ?? []) if (!r.resolved_at) push(r.user_id, { kind: `fraud_flag_${r.severity}`, weight: (SIGNAL_WEIGHTS as any)[`fraud_flag_${r.severity}`] ?? 10, at: r.created_at });
  for (const r of brs.data ?? []) push(r.user_id, { kind: `buyer_${r.kind}`, weight: Math.min(20, Number(r.severity_weight ?? 1) * 4), at: r.created_at });
  for (const r of holds.data ?? []) push(r.user_id, { kind: "account_hold", weight: SIGNAL_WEIGHTS.account_hold, at: new Date().toISOString() });
  for (const r of restr.data ?? []) push(r.user_id, { kind: "restriction", weight: SIGNAL_WEIGHTS.restriction, at: new Date().toISOString() });
  for (const r of reps.data ?? []) {
    if (r.status === "dismissed") continue;
    push(r.subject_user_id, r.status === "resolved" ? { kind: "report_upheld", weight: SIGNAL_WEIGHTS.report_against_upheld, at: r.created_at } : { kind: "report_open", weight: SIGNAL_WEIGHTS.report_against_open, at: r.created_at });
  }
  for (const r of disp.data ?? []) push(r.reported_user_id, { kind: "dispute_against", weight: SIGNAL_WEIGHTS.dispute_against, at: r.created_at });
  for (const r of susp.data ?? []) push(r.user_id, { kind: "suspension", weight: SIGNAL_WEIGHTS.suspension, at: new Date().toISOString() });
  for (const r of abuse.data ?? []) push(r.user_id, { kind: "offer_abuse", weight: SIGNAL_WEIGHTS.offer_abuse, at: r.created_at });
  return out;
}

export async function scoreUsers(ids: string[]): Promise<ScoredUser[]> {
  const [signals, profs, delivered] = await Promise.all([
    collectSignals(ids),
    db.from("profiles").select("id,username,avatar_url,created_at,verification_status,phone_verified,is_seller").in("id", ids),
    db.from("orders").select("seller_id").in("seller_id", ids).eq("shipping_status", "delivered").limit(5000),
  ]);
  const del = new Map<string, number>();
  for (const o of delivered.data ?? []) del.set(o.seller_id, (del.get(o.seller_id) ?? 0) + 1);
  return (profs.data ?? []).map((p: any) => {
    const r = riskScore({
      signals: signals.get(p.id) ?? [],
      verified: p.verification_status === "verified",
      phoneVerified: !!p.phone_verified,
      deliveredOrders: del.get(p.id) ?? 0,
      accountAgeDays: (Date.now() - Date.parse(p.created_at)) / 86_400_000,
    });
    return { userId: p.id as string, username: p.username as string, avatarUrl: (p.avatar_url ?? null) as string | null, isSeller: !!p.is_seller, joined: p.created_at as string, ...r, signalCount: (signals.get(p.id) ?? []).length };
  });
}

/** Risk queue: everyone with any signal in the last year, ranked by score. */
export async function riskQueue(adminId: string) {
  await assertOwnerOrAdmin(adminId);
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const sources = await Promise.all([
    db.from("fraud_flags").select("user_id").is("resolved_at", null).limit(500),
    db.from("buyer_risk_signals").select("user_id").gte("created_at", since).limit(1000),
    db.from("account_holds").select("user_id").eq("status", "active").limit(300),
    db.from("buyer_restrictions").select("user_id").eq("active", true).limit(300),
    db.from("moderation_reports").select("subject_user_id").in("status", ["open", "investigating", "escalated"]).neq("category", "staff_conduct").limit(500),
    db.from("disputes").select("reported_user_id").gte("created_at", since).limit(500),
  ]);
  const ids = new Set<string>();
  for (const s of sources) for (const r of s.data ?? []) { const id = r.user_id ?? r.subject_user_id ?? r.reported_user_id; if (id) ids.add(id); }
  const list = [...ids].slice(0, 300);
  const scored: ScoredUser[] = list.length ? await scoreUsers(list) : [];
  scored.sort((a, b) => b.score - a.score);
  const [flags, holds] = await Promise.all([
    db.from("fraud_flags").select("id,user_id,flag_type,severity,details,created_at").is("resolved_at", null).order("created_at", { ascending: false }).limit(50),
    db.from("account_holds").select("id,user_id,reason,source,created_at").eq("status", "active").order("created_at", { ascending: false }).limit(50),
  ]);
  return { users: scored, flags: (flags.data ?? []) as { id: string; user_id: string; flag_type: string; severity: string; created_at: string }[], holds: (holds.data ?? []) as { id: string; user_id: string; reason: string | null; source: string | null; created_at: string }[] };
}

export async function userActivity(adminId: string, userId: string) {
  await assertOwnerOrAdmin(adminId);
  const [profile, bought, sold, bazaar, filed, against, disputes, susp, holds, restr, names, flags] = await Promise.all([
    db.from("profiles").select("id,username,avatar_url,created_at,is_seller,verification_status,phone_verified").eq("id", userId).maybeSingle(),
    db.from("orders").select("id,order_number,title,amount,status,payment_status,shipping_status,created_at").eq("buyer_id", userId).order("created_at", { ascending: false }).limit(30),
    db.from("orders").select("id,order_number,title,amount,status,payment_status,shipping_status,created_at").eq("seller_id", userId).order("created_at", { ascending: false }).limit(30),
    db.from("bazaar_orders").select("id,order_number,status,total_cents,created_at").eq("buyer_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("moderation_reports").select("id,category,status,created_at,subject_user_id").eq("reporter_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("moderation_reports").select("id,category,status,created_at,reporter_id").eq("subject_user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("disputes").select("id,reason,status,amount_cents,created_at,reporter_id,reported_user_id").or(`reporter_id.eq.${userId},reported_user_id.eq.${userId}`).order("created_at", { ascending: false }).limit(20),
    db.from("user_suspensions").select("id,type,reason,active,expires_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("account_holds").select("id,status,reason,source,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("buyer_restrictions").select("id,kind,reason,active,expires_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("username_history").select("old_username,new_username,changed_at").eq("user_id", userId).order("changed_at", { ascending: false }).limit(10),
    db.from("fraud_flags").select("id,flag_type,severity,resolved_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  if (!profile.data) throw new Error("User not found");
  const [risk] = await scoreUsers([userId]);
  await logView(adminId, "view_user_activity", userId);
  type Ev = { kind: string; at: string; title: string; detail?: string | null };
  const ev: Ev[] = [];
  const money = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;
  for (const o of bought.data ?? []) ev.push({ kind: "Bought", at: o.created_at, title: `${o.order_number ?? o.id.slice(0, 8)} · ${o.title ?? "Order"} · ${money(o.amount)}`, detail: [o.payment_status, o.shipping_status].filter(Boolean).join(" · ") });
  for (const o of sold.data ?? []) ev.push({ kind: "Sold", at: o.created_at, title: `${o.order_number ?? o.id.slice(0, 8)} · ${o.title ?? "Order"} · ${money(o.amount)}`, detail: [o.payment_status, o.shipping_status].filter(Boolean).join(" · ") });
  for (const o of bazaar.data ?? []) ev.push({ kind: "Bazaar order", at: o.created_at, title: `${o.order_number} · $${((o.total_cents ?? 0) / 100).toFixed(2)}`, detail: o.status });
  for (const r of filed.data ?? []) ev.push({ kind: "Report filed", at: r.created_at, title: `${r.category} · ${r.status}` });
  for (const r of against.data ?? []) ev.push({ kind: "Reported", at: r.created_at, title: `${r.category} · ${r.status}` });
  for (const d of disputes.data ?? []) ev.push({ kind: d.reporter_id === userId ? "Dispute opened" : "Dispute against", at: d.created_at, title: `${d.reason ?? "Dispute"} · ${d.status}`, detail: d.amount_cents ? `$${(d.amount_cents / 100).toFixed(2)}` : null });
  for (const s of susp.data ?? []) ev.push({ kind: s.type === "ban" ? "Ban" : "Suspension", at: s.created_at, title: `${s.type}${s.active ? " · active" : " · lifted"}`, detail: s.reason });
  for (const h of holds.data ?? []) ev.push({ kind: "Account hold", at: h.created_at, title: `${h.source ?? "hold"} · ${h.status}`, detail: h.reason });
  for (const r of restr.data ?? []) ev.push({ kind: "Restriction", at: r.created_at, title: `${r.kind}${r.active ? " · active" : " · cleared"}`, detail: r.reason });
  for (const n of names.data ?? []) ev.push({ kind: "Name change", at: n.changed_at, title: `@${n.old_username ?? "—"} → @${n.new_username}` });
  for (const f of flags.data ?? []) ev.push({ kind: "Fraud flag", at: f.created_at, title: `${f.flag_type} · ${f.severity}${f.resolved_at ? " · resolved" : ""}` });
  ev.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { profile: profile.data, risk: risk ?? null, events: ev, counts: { bought: bought.data?.length ?? 0, sold: sold.data?.length ?? 0, reports: (against.data ?? []).length, disputes: (disputes.data ?? []).length } };
}

/** One search box: username, order number (or last digits), signup date, user/report id. */
export async function staffSearch(adminId: string, term: string) {
  await assertOwnerOrAdmin(adminId);
  const q = classifySearch(term);
  const users = new Map<string, any>();
  const orders: any[] = [];
  const reports: any[] = [];
  const cols = "id,username,avatar_url,created_at,is_seller,live_verified";
  if (q.kind === "username") {
    const r = await db.from("profiles").select(cols).ilike("username", `%${q.value.replace(/[%_]/g, "")}%`).limit(25);
    for (const p of r.data ?? []) users.set(p.id, p);
  } else if (q.kind === "date") {
    const start = `${q.value}T00:00:00Z`; const end = new Date(Date.parse(start) + 86_400_000).toISOString();
    const [p, o] = await Promise.all([
      db.from("profiles").select(cols).gte("created_at", start).lt("created_at", end).limit(50),
      db.from("orders").select("id,order_number,title,amount,status,created_at,buyer_id,seller_id").gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).limit(50),
    ]);
    for (const x of p.data ?? []) users.set(x.id, x);
    orders.push(...(o.data ?? []));
  } else if (q.kind === "order") {
    const tail = q.value.replace(/[^A-Z0-9-]/g, "");
    const [m, b] = await Promise.all([
      db.from("orders").select("id,order_number,title,amount,status,created_at,buyer_id,seller_id").ilike("order_number", `%${tail}`).limit(20),
      db.from("bazaar_orders").select("id,order_number,status,total_cents,created_at,buyer_id").ilike("order_number", `%${tail}`).limit(20),
    ]);
    orders.push(...(m.data ?? []), ...(b.data ?? []).map((o: any) => ({ ...o, title: "PB Bazaar order", amount: (o.total_cents ?? 0) / 100, seller_id: null })));
  } else {
    const [p, mr, o] = await Promise.all([
      db.from("profiles").select(cols).eq("id", q.value).limit(1),
      db.from("moderation_reports").select("id,category,status,created_at,subject_user_id,reporter_id").eq("id", q.value).limit(1),
      db.from("orders").select("id,order_number,title,amount,status,created_at,buyer_id,seller_id").eq("id", q.value).limit(1),
    ]);
    for (const x of p.data ?? []) users.set(x.id, x);
    reports.push(...(mr.data ?? []));
    orders.push(...(o.data ?? []));
  }
  const related = new Set<string>();
  for (const o of orders) { if (o.buyer_id) related.add(o.buyer_id); if (o.seller_id) related.add(o.seller_id); }
  for (const r of reports) { if (r.subject_user_id) related.add(r.subject_user_id); if (r.reporter_id) related.add(r.reporter_id); }
  const names = new Map<string, string>();
  if (related.size) {
    const r = await db.from("profiles").select(cols).in("id", [...related]);
    for (const p of r.data ?? []) { names.set(p.id, p.username); users.set(p.id, p); }
  }
  await logView(adminId, "staff_search", null, `${q.kind}:${term.slice(0, 60)}`);
  return {
    kind: q.kind,
    users: [...users.values()],
    orders: orders.map((o) => ({ id: o.id, orderNumber: o.order_number ?? o.id.slice(0, 8), title: o.title ?? "Order", amount: Number(o.amount ?? 0), status: o.status, createdAt: o.created_at, buyer: o.buyer_id ? names.get(o.buyer_id) ?? null : null, seller: o.seller_id ? names.get(o.seller_id) ?? null : null })),
    reports: reports.map((r) => ({ id: r.id, category: r.category, status: r.status, createdAt: r.created_at, subject: names.get(r.subject_user_id) ?? null, reporter: names.get(r.reporter_id) ?? null })),
  };
}

const ALERT_COLUMNS = "id,user_id,event,risk_level,status,created_at";
const ROUTINE_FILTER = (q: any) => q.eq("event", "new_device").eq("risk_level", "low");
/** Every alert on record (or every open one), read in full pages so the totals are exact; `complete` is false only if the read stopped early. */
async function readAlertRows(openOnly: boolean): Promise<{ rows: AlertRow[]; complete: boolean }> {
  const rows: AlertRow[] = [];
  let total: number | null = null;
  for (let from = 0; from < 60_000; from += 1000) {
    let q = db.from("security_events").select(ALERT_COLUMNS, from === 0 ? { count: "exact" } : undefined);
    if (openOnly) q = q.eq("status", "open");
    const page = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
    if (page.error) throw new Error("Security alerts are unavailable.");
    if (from === 0) total = page.count ?? null;
    const got = (page.data ?? []) as AlertRow[];
    rows.push(...got);
    if (got.length === 0 || (total != null && rows.length >= total)) break;
  }
  return { rows, complete: total != null && rows.length >= total };
}

export type SecurityAlertQuery = { status: "open" | "resolved" | "all"; kind: AlertKind; severity: string; sinceDays: number; account: string; page: number };
/**
 * Security alerts for Owner and Administrators, one line per account, counted over every alert on record and
 * returned a page at a time. Nothing is changed or dismissed here.
 */
export async function securityAlerts(adminId: string, f: SecurityAlertQuery) {
  await assertOwnerOrAdmin(adminId);
  const { rows, complete } = await readAlertRows(false);
  const term = f.account.trim().replace(/^@/, "").toLowerCase();
  let accountIds: Set<string> | null = null;
  if (term) {
    accountIds = new Set(rows.map((r) => r.user_id ?? "unknown").filter((id) => id.toLowerCase().startsWith(term)));
    const found = await db.from("profiles").select("id").ilike("username", `%${exactUsernamePattern(term)}%`).limit(200);
    for (const p of (found.data ?? []) as { id: string }[]) accountIds.add(p.id);
  }
  const all = summariseAccounts(rows, { status: f.status, kind: f.kind, severity: f.severity, sinceDays: f.sinceDays, accountIds });
  const pages = Math.max(1, Math.ceil(all.length / ALERT_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(f.page) || 1), pages);
  const accounts = all.slice((page - 1) * ALERT_PAGE_SIZE, page * ALERT_PAGE_SIZE);
  const ids = accounts.map((a) => a.userId).filter((id) => id !== "unknown");
  const { data: profiles } = ids.length ? await db.from("profiles").select("id,username").in("id", ids) : { data: [] };
  const names = new Map<string, string | null>(((profiles ?? []) as Array<{ id: string; username: string | null }>).map((p) => [p.id, p.username]));
  return { accounts: accounts.map((a) => ({ ...a, username: names.get(a.userId) ?? null })), page, pages, accountsTotal: all.length, totals: openTotals(rows), complete };
}

/** The figures behind badges and the attention panel: open alerts only, counted in full. */
export async function securityAlertCounts(adminId: string) {
  await assertOwnerOrAdmin(adminId);
  const { rows, complete } = await readAlertRows(true);
  return { ...openTotals(rows), complete };
}

export type AccountAlertQuery = { userId: string; status: "open" | "resolved" | "all"; kind: AlertKind; offset: number };
const HISTORY_ONLY_EVENTS = "(recognised_browser,device_forgotten,known_device_new_location)";
function accountAlertFilter(q: any, f: { status: string; kind: AlertKind }) {
  if (f.status !== "all") q = q.eq("status", f.status);
  if (f.kind === "routine") q = ROUTINE_FILTER(q);
  if (f.kind === "investigation") { q = q.or("event.neq.new_device,risk_level.neq.low"); if (f.status !== "open") q = q.not("event", "in", HISTORY_ONLY_EVENTS); }
  return q;
}
/** One account's alerts for the chosen status and kind, 100 at a time, each with its original time. */
export async function securityAccountAlerts(adminId: string, f: AccountAlertQuery) {
  await assertOwnerOrAdmin(adminId);
  const offset = Math.max(0, Math.floor(f.offset) || 0);
  const read = await accountAlertFilter(db.from("security_events").select("id,user_id,event,risk_level,status,created_at,details,resolved_at,resolution_note", { count: "exact" }).eq("user_id", f.userId), f)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 99);
  if (read.error) throw new Error("Security alerts are unavailable.");
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  const events: SecurityEvent[] = ((read.data ?? []) as Array<Record<string, any>>).map((r) => ({ id: r["id"], user_id: r["user_id"], event: r["event"], risk_level: r["risk_level"], status: r["status"], created_at: r["created_at"],
    country: text(r["details"]?.country), resolved_at: r["resolved_at"], resolution_note: r["resolution_note"], session: text(r["details"]?.session),
    place: [text(r["details"]?.city), text(r["details"]?.region)].filter(Boolean).join(", ") || null,
    score: typeof r["details"]?.score === "number" ? r["details"].score : null, reasons: Array.isArray(r["details"]?.reasons) ? (r["details"].reasons as unknown[]).filter((x): x is string => typeof x === "string") : [],
    advice: text(r["details"]?.advice) }));
  // How many different browsers and networks stand behind this account's "new device" alerts: many devices on few
  // browsers and networks means new browser sessions (cleared storage, private windows, test browsers), not many people.
  const { data: sig } = await db.from("account_security_signals").select("device_hash,ua_hash,network_hash,created_at").eq("user_id", f.userId).order("created_at", { ascending: false }).limit(1000);
  const list = (sig ?? []) as Array<{ device_hash: string | null; ua_hash: string | null; network_hash: string | null; created_at: string }>;
  // Alerts recorded before sessions were labelled are matched to the sign-in record written just before them.
  const marks = list.map((r) => ({ at: Date.parse(r.created_at), key: r.ua_hash && r.network_hash ? `${r.ua_hash.slice(0, 10)}.${r.network_hash.slice(0, 10)}` : null }));
  for (const e of events) if (!e.session) e.session = sessionForEvent(marks, Date.parse(e.created_at));
  const distinct = (pick: (r: (typeof list)[number]) => string | null) => new Set(list.map(pick).filter(Boolean)).size;
  const counted = await Promise.all([
    db.from("account_security_signals").select("id", { count: "exact", head: true }).eq("user_id", f.userId),
  ]);
  if (offset === 0) await logView(adminId, "security_alerts_viewed", f.userId, `${f.status}/${f.kind}`);
  return { events, total: read.count ?? events.length, offset,
    context: { devices: distinct((r) => r.device_hash), browsers: distinct((r) => r.ua_hash), networks: distinct((r) => r.network_hash), records: counted[0].count ?? list.length, sampled: (counted[0].count ?? list.length) > list.length } };
}

export type ReviewScope = "routine" | "investigation";
/**
 * Mark open alerts reviewed with the reviewer's written reason. "routine" covers only low-risk new-device alerts, for
 * one account or (userId null) every account; "investigation" covers one account's other open alerts, or one alert.
 * The review is written to the administration history first: if that record cannot be saved, nothing is changed.
 * Each alert stays on record with its original time. The answer is read back from the database, never assumed.
 */
export async function resolveSecurityAlerts(adminId: string, userId: string | null, note: string, scope: ReviewScope, eventId?: string | null) {
  await assertOwnerOrAdmin(adminId);
  if (scope === "investigation" && !userId) throw new Error("Choose the account whose investigation you reviewed.");
  const target = (q: any) => {
    q = q.eq("status", "open");
    if (userId) q = q.eq("user_id", userId);
    q = scope === "routine" ? ROUTINE_FILTER(q) : q.or("event.neq.new_device,risk_level.neq.low");
    return eventId ? q.eq("id", eventId) : q;
  };
  const before = await target(db.from("security_events").select("id", { count: "exact", head: true }));
  if (before.error || before.count == null) throw new Error("The alerts could not be read, so nothing was changed.");
  if (before.count === 0) return { resolved: 0, remaining: 0 };
  const what = scope === "routine" ? (userId ? "routine new-device alerts" : "routine new-device alerts on every account") : eventId ? "investigation alert" : "investigation alerts";
  const logged = await db.from("admin_action_log").insert({ admin_id: adminId, action: scope === "routine" ? (userId ? "security_routine_alerts_reviewed" : "security_routine_alerts_reviewed_all") : "security_alerts_reviewed",
    target_table: "security_events", target_id: eventId ?? userId, subject_user_id: userId, reason: `${note} (${before.count} ${what})`.slice(0, 600), after_state: { scope, alerts: before.count } });
  if (logged.error) throw new Error("The review could not be recorded in the administration history, so nothing was changed.");
  const done = await target(db.from("security_events").update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: adminId, resolution_note: note }, { count: "exact" }));
  if (done.error) throw new Error("The alerts could not be updated.");
  const after = await target(db.from("security_events").select("id", { count: "exact", head: true }));
  if (after.error || after.count == null) throw new Error("The alerts were updated, but the result could not be read back. Refresh to see the current count.");
  return { resolved: before.count - after.count, remaining: after.count };
}

/**
 * Owner only: after a staff role was added or removed through the protected database step, record it in the
 * administration history and tell the member. It first confirms the role really is (or is no longer) on the account,
 * so nothing is recorded or announced for a change that did not happen.
 */
export async function recordStaffRoleChange(ownerId: string, targetId: string, role: "admin" | "moderator" | "support", change: "assigned" | "removed") {
  const { data: mine } = await db.from("user_roles").select("role").eq("user_id", ownerId).eq("role", "owner");
  if (!mine?.length) throw new Error("forbidden");
  const { data: has } = await db.from("user_roles").select("role").eq("user_id", targetId).eq("role", role);
  if ((change === "assigned") !== !!has?.length) throw new Error("The role change was not found on the account.");
  const name = role === "admin" ? "Administrator" : role === "moderator" ? "Moderator" : "Support";
  await db.from("admin_action_log").insert({ admin_id: ownerId, action: change === "assigned" ? "staff_role_assigned" : "staff_role_removed", target_table: "user_roles", target_id: targetId, subject_user_id: targetId, reason: `${name} role ${change} by the Owner`, after_state: { role, change } });
  const body = change === "assigned" ? `You have been added to the PullBid Live team as ${name}. Open the Management Center to set your personal staff access code.` : `Your PullBid Live ${name} role has been removed. Your member account is unchanged.`;
  await db.rpc("notify_user", { _user_id: targetId, _type: "system", _category: "system", _body: body, _link: change === "assigned" ? "/admin" : "/settings" }).then(() => undefined, () => undefined);
  return { ok: true };
}
