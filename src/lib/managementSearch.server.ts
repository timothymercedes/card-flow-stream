// One search across the records a staff member may see. Each kind of record is searched only for the roles that can
// already open it in the Management Center, so the search can never show more than the tools themselves.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeOrderFragment } from "./orderLookup";
import { maskReference, paymentReference, searchShape, type MgmtHit } from "./managementShortcuts";
import { staffTier, type StaffRole } from "./staffPortal";

const db = supabaseAdmin as any;
const RANK: Record<StaffRole, number> = { support: 1, moderator: 2, admin: 3, owner: 4 };
export type MgmtSearchResult = { hits: MgmtHit[]; partial: boolean };
const like = (s: string) => `%${s.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
const rows = <T,>(r: { data: T[] | null; error: unknown }, fail: () => void): T[] => { if (r.error) { fail(); return []; } return r.data ?? []; };

/** Members whose sign-in email is exactly the one typed (Owner and Administrators only). The email itself is never returned. */
async function idsByEmail(email: string): Promise<string[]> {
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) return [];
  try {
    const r = await fetch(`${url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}&per_page=20`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) return [];
    const body = (await r.json()) as { users?: { id: string; email?: string | null }[] };
    return (body.users ?? []).filter((u) => (u.email ?? "").toLowerCase() === email).map((u) => u.id);
  } catch { return []; }
}

export async function managementSearch(actor: string, raw: string): Promise<MgmtSearchResult> {
  const roleRows = await db.from("user_roles").select("role").eq("user_id", actor);
  const tier = roleRows.error ? null : staffTier((roleRows.data ?? []).map((r: { role: string }) => String(r.role)));
  if (!tier) throw new Error("Staff access required.");
  const q = searchShape(raw), can = (min: StaffRole) => RANK[tier] >= RANK[min];
  if (q.text.length < 2) return { hits: [], partial: false };
  let partial = false; const fail = () => { partial = true; };
  const hits: MgmtHit[] = [];
  const memberCols = "id, username, shop_name, full_name, is_seller, verification_status";

  // Members, sellers, stores and staff
  let members: any[] = [];
  if (can("admin")) {
    if (q.uuid) members = rows(await db.from("profiles").select(memberCols).eq("id", q.uuid).limit(1), fail);
    else if (q.email) { const ids = await idsByEmail(q.email); if (ids.length) members = rows(await db.from("profiles").select(memberCols).in("id", ids).limit(5), fail); }
    else if (q.handle && q.handle.length >= 2) { const p = like(q.handle); members = rows(await db.from("profiles").select(memberCols).or(`username.ilike.${p},shop_name.ilike.${p},full_name.ilike.${p}`).order("username", { ascending: true }).limit(6), fail); }
    const ids = members.map((m) => m.id as string);
    const [staff, restricted, founders] = ids.length ? await Promise.all([
      db.from("user_roles").select("user_id, role").in("user_id", ids).in("role", ["owner", "admin", "moderator", "support"]),
      db.from("user_suspensions").select("user_id, expires_at").in("user_id", ids).eq("active", true),
      tier === "owner" ? db.from("founders").select("user_id, founder_no, classification").in("user_id", ids) : Promise.resolve({ data: [], error: null }),
    ]) : [{ data: [] }, { data: [] }, { data: [] }];
    const roleOf = new Map<string, string>(); for (const r of (staff.data ?? []) as any[]) { const cur = roleOf.get(r.user_id); if (!cur || RANK[r.role as StaffRole] > RANK[cur as StaffRole]) roleOf.set(r.user_id, r.role); }
    const held = new Set(((restricted.data ?? []) as any[]).filter((r) => !r.expires_at || Date.parse(r.expires_at) > Date.now()).map((r) => r.user_id));
    const founderOf = new Map(((founders.data ?? []) as any[]).map((f) => [f.user_id, f]));
    for (const m of members) {
      const f = founderOf.get(m.id), role = roleOf.get(m.id);
      hits.push({ kind: "member", id: m.id, title: `@${m.username}`, username: m.username, ...(role ? { staffRole: role } : {}), ...(held.has(m.id) ? { restricted: true } : {}), ...(m.is_seller ? { seller: true } : {}),
        detail: [m.full_name, m.shop_name ? `Store: ${m.shop_name}` : null, m.is_seller ? "Seller" : "Member", role ? `Staff: ${role}` : null, f ? `Founder #${f.founder_no}` : null, held.has(m.id) ? "Restricted now" : null, q.email ? "Matched by sign-in email" : null].filter(Boolean).join(" · "),
        to: "/admin", search: { tab: "mod_users", member: m.id } });
    }
    if (tier === "owner" && !q.uuid && !q.email && q.handle && /^[A-Za-z0-9]{4,16}$/.test(q.handle)) {
      for (const f of rows<any>(await db.from("founders").select("user_id, founder_no, referral_code, classification").ilike("referral_code", q.handle).limit(3), fail)) {
        if (!founderOf.has(f.user_id)) hits.push({ kind: "founder", id: f.user_id, title: `Founder #${f.founder_no}`, detail: `Referral code ${f.referral_code} · ${f.classification}`, to: "/admin/owner/founders" });
      }
    }
  }

  // Orders, shipments and tracking numbers (every staff role, as in Order Lookup)
  const fragment = q.order ? normalizeOrderFragment(q.order) : null;
  const tracking = !q.uuid && !q.email && /^[A-Za-z0-9]{8,40}$/.test(q.text.replace(/\s/g, "")) ? q.text.replace(/\s/g, "") : null;
  if (fragment || tracking || q.uuid) {
    const cols = "id,order_number,title,amount,status,payment_status,tracking_number,buyer_id,seller_id";
    const found = new Map<string, any>();
    const add = (list: any[]) => { for (const o of list) found.set(o.id, o); };
    if (q.uuid) add(rows(await db.from("orders").select(cols).eq("id", q.uuid).limit(1), fail));
    if (fragment) add(rows(await db.from("orders").select(cols).ilike("order_number", `%${fragment}`).order("created_at", { ascending: false }).limit(5), fail));
    if (tracking) add(rows(await db.from("orders").select(cols).ilike("tracking_number", tracking).order("created_at", { ascending: false }).limit(3), fail));
    const bz = fragment ? rows<any>(await db.from("bazaar_orders").select("id,order_number,status,total_cents").ilike("order_number", `%${fragment}`).order("created_at", { ascending: false }).limit(3), fail) : [];
    const people = [...new Set([...found.values()].flatMap((o) => [o.buyer_id, o.seller_id]).filter(Boolean))] as string[];
    const names = new Map<string, string>();
    if (people.length) for (const p of rows<any>(await db.from("profiles").select("id,username").in("id", people), fail)) names.set(p.id, p.username);
    for (const o of found.values()) hits.push({ kind: "order", id: o.id, title: o.order_number ?? `Order ${String(o.id).slice(0, 8)}`,
      detail: [o.title, `$${Number(o.amount ?? 0).toFixed(2)}`, o.status, o.payment_status ? `payment ${o.payment_status}` : null, o.tracking_number ? `Tracking ${o.tracking_number}` : null, names.get(o.buyer_id) ? `Buyer @${names.get(o.buyer_id)}` : null, names.get(o.seller_id) ? `Seller @${names.get(o.seller_id)}` : null].filter(Boolean).join(" · "),
      to: "/admin", search: { tab: "lookup", q: o.order_number ?? "" } });
    for (const o of bz) hits.push({ kind: "order", id: o.id, title: o.order_number, detail: `PB Bazaar order · $${((o.total_cents ?? 0) / 100).toFixed(2)} · ${o.status}`, to: "/admin", search: { tab: "lookup", q: o.order_number } });
    if (found.size || bz.length) await db.from("admin_action_log").insert({ admin_id: actor, action: "order.lookup", target_table: "orders", reason: `management search "${fragment ?? tracking ?? q.uuid}" → ${found.size + bz.length} result(s)` });
  }
  if (q.email && can("admin")) await db.from("admin_action_log").insert({ admin_id: actor, action: "member.search_by_email", target_table: "profiles", reason: `management search by sign-in email → ${members.length} result(s)` });


  // Payments and seller withdrawals (Owner only: company money is never shown to other staff).
  if (tier === "owner") {
    const ref = paymentReference(q.text), dollars = (c: unknown) => `$${(Number(c ?? 0) / 100).toFixed(2)}`;
    let financeHits = 0;
    if (ref || q.uuid) {
      const cols = "id,order_number,title,amount,status,payment_status,stripe_payment_intent_id,stripe_charge_id";
      const paid = new Map<string, any>();
      if (ref) for (const o of rows<any>(await db.from("orders").select(cols).or(`stripe_payment_intent_id.eq.${ref},stripe_charge_id.eq.${ref}`).order("created_at", { ascending: false }).limit(5), fail)) paid.set(o.id, o);
      const entries = ref
        ? rows<any>(await db.from("platform_revenue").select("order_id").or(`stripe_payment_intent_id.eq.${ref},stripe_charge_id.eq.${ref}`).not("order_id", "is", null).limit(10), fail)
        : rows<any>(await db.from("platform_revenue").select("order_id").eq("id", q.uuid).not("order_id", "is", null).limit(1), fail);
      const more = [...new Set(entries.map((e) => e.order_id as string))].filter((id) => !paid.has(id));
      if (more.length) for (const o of rows<any>(await db.from("orders").select(cols).in("id", more).limit(5), fail)) paid.set(o.id, o);
      for (const o of paid.values()) { financeHits++; hits.push({ kind: "transaction", id: o.id, title: `Payment · ${o.order_number ?? String(o.id).slice(0, 8)}`,
        detail: [o.title, `$${Number(o.amount ?? 0).toFixed(2)}`, o.payment_status ? `payment ${o.payment_status}` : null, o.status, o.stripe_payment_intent_id ? `Reference ${maskReference(o.stripe_payment_intent_id)}` : null].filter(Boolean).join(" · "),
        to: "/admin", search: { tab: "lookup", q: o.order_number ?? "" } }); }
    }
    const sellers = members.map((m) => m.id as string);
    if (ref || q.uuid || sellers.length) {
      const cols = "id,user_id,amount_cents,status,requested_at,stripe_transfer_id";
      const base = () => db.from("payout_requests").select(cols).order("requested_at", { ascending: false });
      const found = ref ? rows<any>(await base().eq("stripe_transfer_id", ref).limit(3), fail)
        : q.uuid ? rows<any>(await base().or(`id.eq.${q.uuid},user_id.eq.${q.uuid}`).limit(4), fail)
        : rows<any>(await base().in("user_id", sellers).limit(4), fail);
      const who = new Map<string, string>(members.map((m) => [m.id as string, m.username as string]));
      const missing = [...new Set(found.map((w) => w.user_id as string))].filter((id) => !who.has(id));
      if (missing.length) for (const p of rows<any>(await db.from("profiles").select("id,username").in("id", missing), fail)) who.set(p.id, p.username);
      for (const w of found) { financeHits++; hits.push({ kind: "withdrawal", id: w.id, title: `Withdrawal · ${dollars(w.amount_cents)}`,
        detail: [who.get(w.user_id) ? `Seller @${who.get(w.user_id)}` : null, String(w.status), w.requested_at ? `requested ${String(w.requested_at).slice(0, 10)}` : null, w.stripe_transfer_id ? `Reference ${maskReference(w.stripe_transfer_id)}` : null].filter(Boolean).join(" · "),
        to: "/admin/owner/withdrawals", search: { withdrawal: w.id } }); }
    }
    if (financeHits) await db.from("admin_action_log").insert({ admin_id: actor, action: "finance.search", target_table: "payout_requests", reason: `management search for payments and withdrawals → ${financeHits} result(s)` });
  }

  const words = !q.uuid && !q.email && q.handle && q.handle.length >= 3 ? like(q.handle) : null;
  // Support tickets (every staff role)
  if (q.uuid || words) {
    const t = q.uuid ? db.from("support_tickets").select("id,subject,status,priority,category").eq("id", q.uuid) : db.from("support_tickets").select("id,subject,status,priority,category").ilike("subject", words!).order("updated_at", { ascending: false });
    for (const x of rows<any>(await t.limit(4), fail)) hits.push({ kind: "ticket", id: x.id, title: x.subject || "Support ticket", detail: `Support ticket · ${x.status} · ${x.priority} · ${x.category}`, to: "/admin", search: { tab: "support", ticket: x.id } });
  }
  // Reports and disputes (Moderator and above)
  if (can("moderator") && (q.uuid || words)) {
    const r = q.uuid ? db.from("moderation_reports").select("id,category,status,severity,description").eq("id", q.uuid) : db.from("moderation_reports").select("id,category,status,severity,description").ilike("description", words!).order("created_at", { ascending: false });
    for (const x of rows<any>(await r.limit(4), fail)) hits.push({ kind: "report", id: x.id, title: `Report · ${String(x.category).replace(/_/g, " ")}`, detail: `${x.status} · ${x.severity}${x.description ? ` · ${String(x.description).slice(0, 80)}` : ""}`, to: "/admin", search: { tab: "mod_reports", report: x.id } });
  }
  // Listings, auctions and live shows (Administrator and above)
  if (can("admin") && (q.uuid || words)) {
    const l = q.uuid ? db.from("listings").select("id,title,price,is_auction,channel").eq("id", q.uuid) : db.from("listings").select("id,title,price,is_auction,channel").ilike("title", words!).order("created_at", { ascending: false });
    for (const x of rows<any>(await l.limit(4), fail)) hits.push({ kind: "listing", id: x.id, title: x.title || "Listing", detail: `${x.is_auction ? "Auction" : "Listing"}${x.price != null ? ` · $${Number(x.price).toFixed(2)}` : ""}${x.channel ? ` · ${x.channel}` : ""}`, to: "/market/$id", params: { id: x.id } });
    const s = q.uuid ? db.from("live_streams").select("id,title,status").eq("id", q.uuid) : db.from("live_streams").select("id,title,status").ilike("title", words!).order("created_at", { ascending: false });
    for (const x of rows<any>(await s.limit(3), fail)) hits.push({ kind: "show", id: x.id, title: x.title || "Live show", detail: `Live show · ${x.status}`, to: "/live/$id", params: { id: x.id } });
  }
  return { hits, partial };
}

/** The account a restriction form is opened for: current username, restrictions in force and open order obligations. */
export async function memberForAction(actor: string, memberId: string) {
  const roleRows = await db.from("user_roles").select("role").eq("user_id", actor);
  const tier = roleRows.error ? null : staffTier((roleRows.data ?? []).map((r: { role: string }) => String(r.role)));
  if (tier !== "owner" && tier !== "admin") throw new Error("Administrator access required.");
  const p = await db.from("profiles").select("id, username, full_name, shop_name, is_seller, created_at").eq("id", memberId).maybeSingle();
  if (p.error || !p.data) return null;
  // Paid orders that have not been delivered, returned or refunded yet.
  const moving = ["pending_shipment", "label_created", "shipped", "in_transit"];
  const [sus, selling, buying, staff] = await Promise.all([
    db.from("user_suspensions").select("id, type, reason, expires_at, created_at, active").eq("user_id", memberId).order("created_at", { ascending: false }).limit(10),
    db.from("orders").select("id", { head: true, count: "exact" }).eq("seller_id", memberId).eq("payment_status", "paid").in("shipping_status", moving).not("status", "in", "(refunded,cancelled)"),
    db.from("orders").select("id", { head: true, count: "exact" }).eq("buyer_id", memberId).eq("payment_status", "paid").in("shipping_status", moving).not("status", "in", "(refunded,cancelled)"),
    db.from("user_roles").select("role").eq("user_id", memberId).in("role", ["owner", "admin", "moderator", "support"]),
  ]);
  return { id: p.data.id as string, username: p.data.username as string, name: (p.data.full_name ?? null) as string | null, store: (p.data.shop_name ?? null) as string | null, seller: p.data.is_seller === true, joinedAt: String(p.data.created_at),
    staffRoles: ((staff.data ?? []) as any[]).map((r) => String(r.role)),
    restrictions: ((sus.data ?? []) as any[]).map((s) => ({ id: String(s.id), type: String(s.type), reason: String(s.reason ?? ""), active: s.active === true && (!s.expires_at || Date.parse(s.expires_at) > Date.now()), expiresAt: (s.expires_at ?? null) as string | null, at: String(s.created_at) })),
    openSales: selling.error ? null : (selling.count ?? 0) as number | null, openPurchases: buying.error ? null : (buying.count ?? 0) as number | null };
}
