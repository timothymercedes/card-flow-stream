// Server-only side of the Founder Program. Every record is unreachable from browsers; these functions read and act with the
// service connection after checking who is asking. Owner-only steps are checked here and again inside the database.
// Default OFF: while the program settings are off the database refuses joins, referrals, earnings and payouts by itself.
import { buildStatement, easternTime, filterStatement, signedMoney, statementTotals, type CompanyLine, type StatementEntry } from "./founderStatement";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { identityLookupKey, personIdentity } from "./accountSecurity.server";
import { founderMonth } from "./foundingMember";
import { effectiveCapCents, placesLeft } from "./founderEnrollment";
import { myApplication } from "./founderEnrollment.server";
import { canonicalReportJson } from "./founderReportIntegrity";

const db = supabaseAdmin as any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);
const n = (v: unknown) => Number(v ?? 0) || 0;
const chunks = <T,>(rows: T[], size: number) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
const uniq = <T,>(rows: T[]) => [...new Set(rows.filter(Boolean))];
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function isOwner(userId: string): Promise<boolean> {
  const r = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  return !r.error && (r.data ?? []).length > 0;
}
async function requireOwner(userId: string) { if (!(await isOwner(userId))) throw new Error("Owner access required."); }
async function log(actor: string | null, action: string, target: string | null, details: Record<string, unknown> = {}) {
  await db.rpc("founder_log", { _actor: actor, _action: action, _target: target, _details: details }).then(() => undefined, () => undefined);
}
async function all<T = any>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, maxPages = 20): Promise<{ rows: T[]; complete: boolean }> {
  const rows: T[] = [];
  for (let p = 0; p < maxPages; p++) {
    const r = await build(p * 1000, p * 1000 + 999);
    if (r.error) throw new Error("Founder records could not be read.");
    rows.push(...(r.data ?? []));
    if ((r.data ?? []).length < 1000) return { rows, complete: true };
  }
  return { rows, complete: false };
}
async function byId(table: string, cols: string, ids: string[]): Promise<Map<string, any>> {
  const m = new Map<string, any>();
  for (const part of chunks(uniq(ids), 200)) { const r = await db.from(table).select(cols).in(table === "founders" ? "user_id" : "id", part); for (const row of (r.data ?? []) as any[]) m.set(row.id ?? row.user_id, row); }
  return m;
}

export type FounderSettings = {
  enrollment_open: boolean; opened_at: string | null; referrals_enabled: boolean; earnings_enabled: boolean; payouts_enabled: boolean; spins_enabled: boolean;
  seller_bonus_enabled: boolean; buyer_credit_enabled: boolean; monthly_cap_cents: number; withdrawal_min_cents: number; hold_days: number;
  qualify_referrals: number; qualify_purchasers: number; qualify_sellers: number; qualify_sales_cents: number; conversion_days: number; referral_expiry_days: number;
  attribution_window_days: number; termination_notice_days: number; agreement_notice_days: number; emergency_floor_cents: number; updated_at: string;
  enrollment_limit?: number | null; monthly_budget_cents?: number | null;
};
async function settings(): Promise<FounderSettings | null> {
  const r = await db.from("founder_program_settings").select("*").maybeSingle();
  if (r.error) { if (MISSING.has(r.error.code ?? "")) return null; throw new Error("The Founder Program could not be read."); }
  return r.data as FounderSettings;
}

/**
 * Public: whether applications are open, places left and the agreement in force. Nothing else.
 * Applying, approval, badges and referral links depend only on the Owner's enrollment and referral switches; earnings, payouts and
 * every other money feature stay behind the separate release setting.
 */
export async function founderProgramStatus() {
  const s = await settings();
  if (!s) return { installed: false as const };
  const c = await db.from("founders").select("user_id", { count: "exact", head: true }).is("removed_at", null);
  if (c.error || c.count == null) throw new Error("Founder availability could not be read. Please retry.");
  const enrolled = c.count;
  const limit = s.enrollment_limit === undefined ? 1000 : s.enrollment_limit === null ? null : n(s.enrollment_limit);
  const left = placesLeft(limit, enrolled);
  const v = await db.from("founder_agreement_versions").select("version,title,body,effective_at").lte("effective_at", new Date().toISOString()).order("version", { ascending: false }).limit(1);
  if (v.error) throw new Error("The Founder agreement could not be read. Please retry.");
  const t = ((v.data ?? []) as any[])[0];
  return { installed: true as const, enrollmentOpen: s.enrollment_open === true, referralsEnabled: s.referrals_enabled === true, spotsTaken: enrolled, spotsLeft: left ?? 1_000_000, unlimited: left === null,
    terms: t ? { version: n(t.version), title: String(t.title), body: String(t.body) } : null };
}

async function agreementsFor(founderId: string | null) {
  const v = await db.from("founder_agreement_versions").select("version,title,body,body_sha256,published_at,effective_at").order("version", { ascending: false }).limit(20);
  const d = founderId ? await db.from("founder_agreement_decisions").select("version,decision,decided_at,body_sha256").eq("founder_id", founderId).order("decided_at", { ascending: true }) : { data: [] };
  const now = Date.now();
  const versions = ((v.data ?? []) as any[]).map((x) => ({ version: n(x.version), title: String(x.title), body: String(x.body), sha256: String(x.body_sha256), publishedAt: String(x.published_at), effectiveAt: String(x.effective_at), inForce: false }));
  const inForce = versions.find((x) => Date.parse(x.effectiveAt) <= now) ?? null;
  if (inForce) inForce.inForce = true;
  const latest: Record<number, { decision: string; decidedAt: string }> = {};
  for (const x of (d.data ?? []) as any[]) latest[n(x.version)] = { decision: String(x.decision), decidedAt: String(x.decided_at) };
  return { versions, inForceVersion: inForce?.version ?? null, upcoming: versions.filter((x) => Date.parse(x.effectiveAt) > now), decisions: latest, history: (d.data ?? []) as any[] };
}

async function balancesOf(founderId: string) {
  const b = await db.from("founder_bucket_balances").select("bucket,cents").eq("account", "founder").eq("founder_id", founderId);
  const m: Record<string, number> = {};
  for (const x of (b.data ?? []) as any[]) m[x.bucket] = n(x.cents);
  const l = await all<any>((f, t) => db.from("founder_ledger").select("kind,amount_cents").eq("founder_id", founderId).in("kind", ["accrual", "reversal"]).range(f, t));
  const earned = l.rows.filter((x) => x.kind === "accrual").reduce((a, x) => a + n(x.amount_cents), 0), reversed = l.rows.filter((x) => x.kind === "reversal").reduce((a, x) => a + n(x.amount_cents), 0);
  const available = n(m["available"]);
  return { pendingCents: n(m["pending"]), availableCents: Math.max(0, available), owedCents: Math.max(0, -available), processingCents: n(m["processing"]), paidCents: n(m["paid"]), reversedCents: reversed, lifetimeCents: earned - reversed };
}

/** The signed-in member's own Founder view. Only their own earnings, referrals, notices and agreements; never company savings or other people's sales. */
export async function myFounder(userId: string) {
  const s = await settings();
  if (!s) return { installed: false as const };
  const status = await founderProgramStatus();
  const own = await db.from("founders").select("*").eq("user_id", userId).maybeSingle();
  if (own.error) throw new Error("Your Founder status could not be read. Please retry.");
  const f = own.data as any;
  const agreements = await agreementsFor(f ? userId : null);
  const application = await myApplication(userId);
  const program = { enrollmentOpen: s.enrollment_open === true, referralsEnabled: s.referrals_enabled === true, earningsEnabled: founderProgramReleased() && s.earnings_enabled, payoutsEnabled: false, spinsEnabled: false,
    spotsLeft: status.installed ? status.spotsLeft : 0, monthlyCapCents: effectiveCapCents(f?.monthly_cap_cents === null || f?.monthly_cap_cents === undefined ? null : n(f.monthly_cap_cents), n(s.monthly_cap_cents)), withdrawalMinCents: n(s.withdrawal_min_cents), holdDays: n(s.hold_days),
    qualifyReferrals: n(s.qualify_referrals), qualifyPurchasers: n(s.qualify_purchasers), qualifySellers: n(s.qualify_sellers), qualifySalesCents: n(s.qualify_sales_cents), conversionDays: n(s.conversion_days), referralExpiryDays: n(s.referral_expiry_days) };
  if (!f) return { installed: true as const, program, founder: null, agreements, application };
  const month = `${founderMonth(new Date())}-01`;
  const [balances, earned, metrics, refs, ledger, notices, withdrawals, cases, results] = await Promise.all([
    balancesOf(userId),
    db.rpc("founder_month_earned", { _founder: userId, _month: month }),
    db.rpc("founder_month_metrics", { _founder: userId, _month: month, _upto: new Date().toISOString() }),
    db.from("founder_referrals").select("referred_user_id,username_at_attribution,attributed_at,status,first_purchase_at,last_purchase_at,first_sale_at,last_sale_at,buyer_expired_at,seller_expired_at").eq("founder_id", userId).order("attributed_at", { ascending: false }).limit(500),
    db.from("founder_ledger").select("seq,order_id,side,kind,from_bucket,to_bucket,amount_cents,reason,month,created_at").eq("founder_id", userId).order("seq", { ascending: false }).limit(300),
    db.from("founder_notices").select("id,kind,body,effective_at,created_at").eq("founder_id", userId).order("id", { ascending: false }).limit(50),
    db.from("founder_withdrawals").select("id,amount_cents,status,final_payout,requested_at,settled_at").eq("founder_id", userId).order("requested_at", { ascending: false }).limit(50),
    db.from("founder_cases").select("id,kind,status,summary,resolution,opened_at,decided_at").eq("founder_id", userId).order("opened_at", { ascending: false }).limit(50),
    db.from("founder_monthly_results").select("month,new_referrals,purchasers,sellers,sales_cents,qualified,status_after").eq("founder_id", userId).order("month", { ascending: false }).limit(24),
  ]);
  const lines = (ledger.data ?? []) as any[];
  const sales = await byIdOrders(uniq(lines.map((x) => x.order_id)));
  const m = (metrics.data ?? {}) as Record<string, unknown>;
  return {
    installed: true as const, program, agreements, application,
    founder: { classification: f.classification === "legendary" ? "legendary" as const : "founder" as const, ownCap: f.monthly_cap_cents !== null && f.monthly_cap_cents !== undefined, agreementNote: f.agreement_note ?? null,
      ownerSuspended: !!f.owner_suspended_at, removed: !!f.removed_at, number: n(f.founder_no), tier: String(f.tier), code: String(f.referral_code), joinedAt: String(f.joined_at), status: String(f.financial_status), statusSince: String(f.status_since),
      ineligibleSince: f.ineligible_since ?? null, ineligibleReason: f.ineligible_reason ?? null, terminationEffectiveAt: f.termination_effective_at ?? null, spinsGranted: n(f.spins_granted),
      identityVerified: !!f.identity_verified_at, taxStatus: String(f.tax_status), payoutVerified: !!f.payout_verified_at, recognition: !f.recognition_revoked_at },
    balances: { ...balances, monthEarnedCents: n(earned.data) },
    progress: { month, newReferrals: n(m["new_referrals"]), purchasers: n(m["purchasers"]), sellers: n(m["sellers"]), salesCents: n(m["sales_cents"]), convertedRecently: m["converted_recently"] === true, qualified: m["qualified"] === true },
    referrals: ((refs.data ?? []) as any[]).map((r) => ({ name: r.username_at_attribution ?? "member", attributedAt: String(r.attributed_at), status: String(r.status), lastPurchaseAt: r.last_purchase_at ?? null, lastSaleAt: r.last_sale_at ?? null, buyingExpiredAt: r.buyer_expired_at ?? null, sellingExpiredAt: r.seller_expired_at ?? null, converted: !!(r.first_purchase_at || r.first_sale_at) })),
    statement: lines.map((x) => ({ seq: n(x.seq), at: String(x.created_at), kind: String(x.kind), amountCents: n(x.amount_cents), from: x.from_bucket ?? null, to: x.to_bucket ?? null, reason: String(x.reason), orderNumber: sales.get(x.order_id)?.order_number ?? null, paidAt: sales.get(x.order_id)?.paid_at ?? null, releaseAt: sales.get(x.order_id)?.release_at ?? null })),
    notices: ((notices.data ?? []) as any[]).map((x) => ({ id: n(x.id), kind: String(x.kind), body: String(x.body), effectiveAt: x.effective_at ?? null, at: String(x.created_at) })),
    withdrawals: ((withdrawals.data ?? []) as any[]).map((x) => ({ id: String(x.id), amountCents: n(x.amount_cents), status: String(x.status), finalPayout: x.final_payout === true, requestedAt: String(x.requested_at), settledAt: x.settled_at ?? null })),
    cases: ((cases.data ?? []) as any[]).map((x) => ({ id: String(x.id), kind: String(x.kind), status: String(x.status), summary: String(x.summary), resolution: x.resolution ?? null, openedAt: String(x.opened_at), decidedAt: x.decided_at ?? null })),
    months: ((results.data ?? []) as any[]).map((x) => ({ month: String(x.month), newReferrals: n(x.new_referrals), purchasers: n(x.purchasers), sellers: n(x.sellers), salesCents: n(x.sales_cents), qualified: x.qualified === true, statusAfter: String(x.status_after) })),
  };
}
async function byIdOrders(ids: string[]): Promise<Map<string, any>> {
  const m = new Map<string, any>();
  for (const part of chunks(ids, 200)) { const r = await db.from("founder_sale_allocations").select("*").in("order_id", part); for (const row of (r.data ?? []) as any[]) m.set(row.order_id, row); }
  return m;
}

const JOIN_REASONS: Record<string, string> = {
  closed: "The Founder Program is not open.", already_founder: "You are already a Founder.", no_account: "Your account could not be found.",
  not_verified: "Confirm your email and verify your phone number first.", not_in_good_standing: "Your account cannot join right now.",
  duplicate_person: "A Founder spot is already held by this person.", agreement_required: "Accept the current Founder terms to join.", full: "All 1,000 Founder spots are taken.",
};
/** Claiming a number without the Owner's approval no longer exists; members apply at /founders/join. */
export async function joinFounder(_userId: string, _agreementVersion: number | null, _evidence: Record<string, unknown>) {
  return { ok: false as const, reason: "approval_required", message: "Founder places are given by the Owner. Apply on the Founder Program page." };
}
/** Records who referred this member: only the first valid referral ever counts, and only for a verified, genuinely new member. */
export async function attributeReferral(userId: string, code: string) {
  const id = await personIdentity(userId);
  const r = await db.rpc("founder_attribute", { _referred: userId, _code: code, _identity_keys: id.keys, _linked: id.linked });
  if (r.error) return { ok: false as const, reason: "unavailable" };
  const out = (r.data ?? {}) as Record<string, unknown>;
  return out["ok"] === true ? { ok: true as const } : { ok: false as const, reason: String(out["reason"]) };
}
export async function decideAgreement(userId: string, version: number, decision: "accepted" | "declined", evidence: Record<string, unknown>) {
  const r = await db.rpc("founder_decide_agreement", { _founder: userId, _version: version, _decision: decision, _evidence: evidence });
  if (r.error || (r.data as any)?.ok !== true) throw new Error("Your answer could not be saved.");
  return { ok: true as const };
}
export async function requestWithdrawal(_userId: string, _amountCents: number, _key: string) {
  // No payout provider contract has been approved. Never reserve a real withdrawal in this candidate.
  return { ok: false as const, message: "Founder payouts are not available until provider, funding and launch approvals are complete." };
}
export async function openFounderCase(userId: string, kind: "founder_dispute" | "reinstatement_request", summary: string) {
  const f = await db.from("founders").select("user_id").eq("user_id", userId).maybeSingle();
  if (!f.data) throw new Error("Founder account not found.");
  const open = await db.from("founder_cases").select("id", { count: "exact", head: true }).eq("founder_id", userId).eq("kind", kind).eq("status", "open");
  if (n(open.count) >= 3) return { ok: false as const, message: "You already have open requests of this kind." };
  const r = await db.from("founder_cases").insert({ kind, founder_id: userId, summary, opened_by: userId });
  if (r.error) throw new Error("Your request could not be sent.");
  await log(userId, `case_opened_${kind}`, userId);
  return { ok: true as const };
}

// ---------------------------------------------------------------- Owner
export async function ownerOverview(actor: string) {
  if (!(await isOwner(actor))) return null;
  const s = await settings();
  if (!s) return { installed: false as const };
  const [founders, position, integrity, buckets, cases, audit, pendingWd, refs] = await Promise.all([
    all<any>((f, t) => db.from("founders").select("tier,financial_status").range(f, t)),
    db.rpc("founder_company_position"), db.rpc("founder_integrity"),
    db.from("founder_bucket_balances").select("account,bucket,cents").eq("account", "founder"),
    db.from("founder_cases").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("founder_audit").select("id,actor_id,action,target,details,created_at").order("id", { ascending: false }).limit(40),
    db.from("founder_withdrawals").select("id", { count: "exact", head: true }).eq("status", "processing"),
    db.from("founder_referrals").select("referred_user_id", { count: "exact", head: true }),
  ]);
  const count = (k: "tier" | "financial_status") => founders.rows.reduce<Record<string, number>>((a, f) => { a[f[k]] = (a[f[k]] ?? 0) + 1; return a; }, {});
  const totals: Record<string, number> = {};
  for (const b of (buckets.data ?? []) as any[]) totals[b.bucket] = (totals[b.bucket] ?? 0) + n(b.cents);
  return { installed: true as const, settings: s, founders: founders.rows.length, spotsLeft: Math.max(0, 1000 - founders.rows.length), byTier: count("tier"), byStatus: count("financial_status"),
    released: founderProgramReleased(), referrals: n(refs.count), position: (position.data ?? {}) as Record<string, number>, integrity: (integrity.data ?? {}) as Record<string, any>, totals, openCases: n(cases.count), withdrawalsInProgress: n(pendingWd.count),
    audit: ((audit.data ?? []) as any[]).map((a) => ({ id: n(a.id), actorId: a.actor_id ?? null, action: String(a.action), target: a.target ?? null, details: a.details ?? {}, at: String(a.created_at) })), asOf: new Date().toISOString() };
}

type DirFilter = { q: string; tier: string; status: string; page: number };
/** Founder directory with server-side search and paging. An exact email or phone is matched through its protected key only and the lookup is audited. */
export async function ownerDirectory(actor: string, f: DirFilter) {
  await requireOwner(actor);
  const { rows } = await all<any>((a, b) => db.from("founders").select("*").order("founder_no").range(a, b));
  const profiles = await byId("profiles", "id,username,full_name", rows.map((r) => r.user_id));
  const q = f.q.trim().toLowerCase();
  let key: string | null = null;
  if (q.includes("@")) key = identityLookupKey("email", q); else if (/^\+?[\d\s().-]{10,}$/.test(q)) key = identityLookupKey("phone", q);
  if (key) await log(actor, "sensitive_lookup", "directory", { kind: key.split(":")[0] });
  else if (q) await log(actor, "search", "directory", { length: q.length });
  const hit = rows.filter((r) => {
    if (f.tier && r.tier !== f.tier) return false;
    if (f.status && r.financial_status !== f.status) return false;
    if (!q) return true;
    if (key) return ((r.identity_keys ?? []) as string[]).includes(key);
    const p = profiles.get(r.user_id);
    return [String(r.founder_no), `#${r.founder_no}`, r.user_id, r.referral_code, r.username_at_join, p?.username, p?.full_name, r.tier, r.financial_status].some((v) => String(v ?? "").toLowerCase().includes(q));
  });
  const size = 25, page = Math.max(0, f.page);
  return { total: rows.length, count: hit.length, page, pages: Math.max(1, Math.ceil(hit.length / size)),
    rows: hit.slice(page * size, page * size + size).map((r) => ({ id: String(r.user_id), number: n(r.founder_no), tier: String(r.tier), joinedAt: String(r.joined_at), code: String(r.referral_code), usernameAtJoin: r.username_at_join ?? null,
      username: profiles.get(r.user_id)?.username ?? null, name: profiles.get(r.user_id)?.full_name ?? null, status: String(r.financial_status), statusSince: String(r.status_since), ineligibleSince: r.ineligible_since ?? null,
      ineligibleReason: r.ineligible_reason ?? null, terminationEffectiveAt: r.termination_effective_at ?? null, missedMonths: n(r.failed_months), identityVerified: !!r.identity_verified_at, taxStatus: String(r.tax_status), payoutVerified: !!r.payout_verified_at, recognition: !r.recognition_revoked_at, closed: !!r.account_closed_at,
      legendary: r.classification === "legendary", capCents: r.monthly_cap_cents === null || r.monthly_cap_cents === undefined ? null : n(r.monthly_cap_cents), ownerSuspended: !!r.owner_suspended_at, removed: !!r.removed_at })) };
}

async function saleRows(allocs: any[]) {
  const people = await byId("profiles", "id,username", allocs.flatMap((a) => [a.buyer_id, a.seller_id]));
  return allocs.map((a) => ({ orderId: String(a.order_id), orderNumber: a.order_number ?? null, streamId: a.stream_id ?? null, paidAt: String(a.paid_at), month: String(a.month), buyerId: String(a.buyer_id), sellerId: String(a.seller_id),
    buyer: people.get(a.buyer_id)?.username ?? null, seller: people.get(a.seller_id)?.username ?? null, eligible: a.channel_eligible === true, ineligibleReason: a.ineligible_reason ?? null,
    saleCents: n(a.merch_cents), commissionAtPaymentCents: n(a.commission_at_payment_cents), commissionCents: n(a.final_commission_cents),
    buyerFounderId: a.buyer_founder_id ?? null, buyerState: String(a.buyer_state), buyerFounderCents: n(a.buyer_founder_cents), buyerCompanyCents: n(a.buyer_company_cents),
    sellerFounderId: a.seller_founder_id ?? null, sellerState: String(a.seller_state), sellerFounderCents: n(a.seller_founder_cents), sellerCompanyCents: n(a.seller_company_cents),
    agreementVersion: a.seller_agreement_version ?? a.buyer_agreement_version ?? null, state: String(a.state), deliveredAt: a.delivered_at ?? null, reconciledAt: a.reconciled_at ?? null, releaseAt: a.release_at ?? null, releasedAt: a.released_at ?? null }));
}

/** Everything about one founder for the Owner: referrals as sellers and buyers, every eligible and ineligible sale, ledger, withdrawals, status, months, agreements, evidence. */
export async function ownerFounder(actor: string, founderId: string) {
  await requireOwner(actor);
  const f = (await db.from("founders").select("*").eq("user_id", founderId).maybeSingle()).data as any;
  if (!f) return null;
  const [profile, balances, refs, allocs, ledger, withdrawals, events, months, notices, cases, agreements, audit] = await Promise.all([
    db.from("profiles").select("username,full_name,seller_status").eq("id", founderId).maybeSingle(), balancesOf(founderId),
    all<any>((a, b) => db.from("founder_referrals").select("*").eq("founder_id", founderId).order("attributed_at", { ascending: false }).range(a, b)),
    all<any>((a, b) => db.from("founder_sale_allocations").select("*").or(`buyer_founder_id.eq.${founderId},seller_founder_id.eq.${founderId}`).order("paid_at", { ascending: false }).range(a, b), 5),
    all<any>((a, b) => db.from("founder_ledger").select("*").or(`founder_id.eq.${founderId},source_founder_id.eq.${founderId}`).order("seq", { ascending: false }).range(a, b), 5),
    db.from("founder_withdrawals").select("*").eq("founder_id", founderId).order("requested_at", { ascending: false }).limit(200),
    db.from("founder_status_events").select("*").eq("founder_id", founderId).order("id", { ascending: true }).limit(500),
    db.from("founder_monthly_results").select("*").eq("founder_id", founderId).order("month", { ascending: false }).limit(60),
    db.from("founder_notices").select("id,kind,body,effective_at,in_app_delivered,created_at").eq("founder_id", founderId).order("id", { ascending: false }).limit(200),
    db.from("founder_cases").select("*").eq("founder_id", founderId).order("opened_at", { ascending: false }).limit(100),
    agreementsFor(founderId),
    db.from("founder_audit").select("id,actor_id,action,details,created_at").eq("target", founderId).order("id", { ascending: false }).limit(100),
  ]);
  const names = await byId("profiles", "id,username,full_name,seller_status", refs.rows.map((r) => r.referred_user_id));
  const sales = await saleRows(allocs.rows);
  await log(actor, "founder_viewed", founderId);
  const mine = (s: (typeof sales)[number]) => (s.sellerFounderId === founderId ? { cents: s.sellerFounderCents, company: s.sellerCompanyCents, state: s.sellerState } : { cents: 0, company: 0, state: "none" });
  const mineB = (s: (typeof sales)[number]) => (s.buyerFounderId === founderId ? { cents: s.buyerFounderCents, company: s.buyerCompanyCents, state: s.buyerState } : { cents: 0, company: 0, state: "none" });
  const referral = (r: any) => {
    const asSeller = sales.filter((s) => s.sellerId === r.referred_user_id && s.sellerFounderId === founderId), asBuyer = sales.filter((s) => s.buyerId === r.referred_user_id && s.buyerFounderId === founderId);
    const sum = (rows: typeof sales, pick: (s: (typeof sales)[number]) => number) => rows.reduce((a, s) => a + pick(s), 0);
    const after = (rows: typeof sales) => (f.ineligible_since ? rows.filter((s) => Date.parse(s.paidAt) >= Date.parse(f.ineligible_since)) : []);
    return { id: String(r.referred_user_id), username: names.get(r.referred_user_id)?.username ?? r.username_at_attribution ?? null, usernameAtAttribution: r.username_at_attribution ?? null, name: names.get(r.referred_user_id)?.full_name ?? null,
      isSeller: names.get(r.referred_user_id)?.seller_status === "approved" || !!r.first_sale_at, attributedAt: String(r.attributed_at), status: String(r.status), voidReason: r.void_reason ?? null,
      firstPurchaseAt: r.first_purchase_at ?? null, lastPurchaseAt: r.last_purchase_at ?? null, firstSaleAt: r.first_sale_at ?? null, lastSaleAt: r.last_sale_at ?? null, firstSaleCompletedAt: r.first_sale_completed_at ?? null,
      buyingWarnStage: n(r.buyer_warn_stage), sellingWarnStage: n(r.seller_warn_stage), buyingExpiredAt: r.buyer_expired_at ?? null, sellingExpiredAt: r.seller_expired_at ?? null,
      selling: { orders: asSeller.length, eligibleOrders: asSeller.filter((s) => s.eligible).length, saleCents: sum(asSeller, (s) => s.saleCents), commissionCents: sum(asSeller, (s) => s.commissionCents), founderCents: sum(asSeller, (s) => mine(s).cents), companyCents: sum(asSeller, (s) => mine(s).company), afterCutoffCompanyCents: sum(after(asSeller), (s) => mine(s).company) },
      buying: { orders: asBuyer.length, eligibleOrders: asBuyer.filter((s) => s.eligible).length, saleCents: sum(asBuyer, (s) => s.saleCents), commissionCents: sum(asBuyer, (s) => s.commissionCents), founderCents: sum(asBuyer, (s) => mineB(s).cents), companyCents: sum(asBuyer, (s) => mineB(s).company), afterCutoffCompanyCents: sum(after(asBuyer), (s) => mineB(s).company) } };
  };
  const companyLines = ledger.rows.filter((l) => l.account === "company");
  const contributed = companyLines.filter((l) => l.kind === "company_contribution").reduce((a, l) => a + n(l.amount_cents), 0) - companyLines.filter((l) => l.kind === "company_reversal").reduce((a, l) => a + n(l.amount_cents), 0);
  return {
    founder: { id: founderId, number: n(f.founder_no), tier: String(f.tier), code: String(f.referral_code), joinedAt: String(f.joined_at), usernameAtJoin: f.username_at_join ?? null, username: profile.data?.username ?? null, name: profile.data?.full_name ?? null,
      status: String(f.financial_status), statusSince: String(f.status_since), ineligibleSince: f.ineligible_since ?? null, ineligibleReason: f.ineligible_reason ?? null, missedMonths: n(f.failed_months),
      terminationNoticeAt: f.termination_notice_at ?? null, terminationEffectiveAt: f.termination_effective_at ?? null, lastConversionAt: f.last_conversion_at ?? null, spinsGranted: n(f.spins_granted),
      identityVerified: !!f.identity_verified_at, taxStatus: String(f.tax_status), payoutVerified: !!f.payout_verified_at, recognition: !f.recognition_revoked_at, recognitionReason: f.recognition_revoked_reason ?? null, closed: !!f.account_closed_at,
      legendary: f.classification === "legendary", capCents: f.monthly_cap_cents === null || f.monthly_cap_cents === undefined ? null : n(f.monthly_cap_cents), agreementNote: f.agreement_note ?? null,
      ownerSuspendedAt: f.owner_suspended_at ?? null, ownerSuspendedReason: f.owner_suspended_reason ?? null, removedAt: f.removed_at ?? null, removedReason: f.removed_reason ?? null },
    balances, companyContributedCents: contributed, companyTransferredCents: companyLines.filter((l) => l.kind === "owner_transfer").reduce((a, l) => a + n(l.amount_cents), 0),
    referrals: refs.rows.map(referral), sales, salesComplete: allocs.complete,
    ledger: ledger.rows.map((l) => ({ seq: n(l.seq), at: String(l.created_at), account: String(l.account), kind: String(l.kind), from: l.from_bucket ?? null, to: l.to_bucket ?? null, amountCents: n(l.amount_cents), reason: String(l.reason), orderId: l.order_id ?? null, side: l.side ?? null, providerRef: l.provider_ref ?? null, transferId: l.transfer_id ?? null, hash: String(l.row_hash).slice(0, 16) })),
    withdrawals: ((withdrawals.data ?? []) as any[]).map((w) => ({ id: String(w.id), amountCents: n(w.amount_cents), status: String(w.status), finalPayout: w.final_payout === true, simulated: w.simulated === true, providerRef: w.provider_ref ?? null, requestedAt: String(w.requested_at), settledAt: w.settled_at ?? null })),
    statusHistory: ((events.data ?? []) as any[]).map((e) => ({ from: e.from_status ?? null, to: String(e.to_status), effectiveAt: String(e.effective_at), reason: String(e.reason), month: e.month ?? null, actorId: e.actor_id ?? null, recordedAt: String(e.created_at) })),
    months: ((months.data ?? []) as any[]).map((x) => ({ month: String(x.month), newReferrals: n(x.new_referrals), purchasers: n(x.purchasers), sellers: n(x.sellers), salesCents: n(x.sales_cents), convertedRecently: x.converted_recently === true, qualified: x.qualified === true, statusBefore: String(x.status_before), statusAfter: String(x.status_after), effectiveAt: String(x.effective_at) })),
    notices: ((notices.data ?? []) as any[]).map((x) => ({ id: n(x.id), kind: String(x.kind), body: String(x.body), effectiveAt: x.effective_at ?? null, inApp: x.in_app_delivered === true, at: String(x.created_at) })),
    cases: ((cases.data ?? []) as any[]).map((c) => ({ id: String(c.id), kind: String(c.kind), status: String(c.status), summary: String(c.summary), resolution: c.resolution ?? null, openedAt: String(c.opened_at), decidedAt: c.decided_at ?? null, referredUserId: c.referred_user_id ?? null, orderId: c.order_id ?? null })),
    agreements: { inForceVersion: agreements.inForceVersion, versions: agreements.versions.map(({ body: _b, ...v }) => v), history: agreements.history },
    audit: ((audit.data ?? []) as any[]).map((a) => ({ id: n(a.id), actorId: a.actor_id ?? null, action: String(a.action), details: a.details ?? {}, at: String(a.created_at) })),
    asOf: new Date().toISOString(),
  };
}

export type AccountFilter = { q: string; reason: string; status: string; tier: string; from: string | null; to: string | null; founderId: string | null; minCents: number | null; maxCents: number | null; page: number };
type Contribution = { key: string; founderId: string; founderNumber: number; tier: string; founderName: string | null; founderUsername: string | null; usernameAtJoin: string | null; founderStatus: string; inactiveSince: string | null; inactiveReason: string | null;
  orderId: string; orderNumber: string | null; streamId: string | null; paymentRef: string | null; paidAt: string | null; side: string; reason: string; seller: string | null; buyer: string | null; sellerId: string | null; buyerId: string | null;
  agreementVersion: number | null; saleCents: number; commissionCents: number; grossCents: number; reversedCents: number; netCents: number; provisionalCents: number; heldCents: number; transferredCents: number; afterCutoff: boolean; recordedAt: string };

async function contributions(): Promise<{ rows: Contribution[]; complete: boolean }> {
  const src = await all<any>((a, b) => db.from("founder_company_sources").select("*").order("first_at", { ascending: false }).range(a, b));
  const orders = uniq(src.rows.map((r) => String(r.order_id)));
  const allocs = await byIdOrders(orders), founders = await byId("founders", "user_id,founder_no,tier,username_at_join,financial_status,ineligible_since,ineligible_reason", src.rows.map((r) => r.source_founder_id));
  const pay = await byId("orders", "id,stripe_payment_intent_id", orders);
  const people = await byId("profiles", "id,username,full_name", [...src.rows.map((r) => r.source_founder_id), ...[...allocs.values()].flatMap((a) => [a.buyer_id, a.seller_id])]);
  return { complete: src.complete, rows: src.rows.map((r) => {
    const a = allocs.get(r.order_id), f = founders.get(r.source_founder_id), gross = n(r.gross_cents), rev = n(r.reversed_cents);
    return { key: `${r.order_id}:${r.side}`, founderId: String(r.source_founder_id), founderNumber: n(f?.founder_no), tier: String(f?.tier ?? ""), founderName: people.get(r.source_founder_id)?.full_name ?? null, founderUsername: people.get(r.source_founder_id)?.username ?? null,
      usernameAtJoin: f?.username_at_join ?? null, founderStatus: String(f?.financial_status ?? ""), inactiveSince: f?.ineligible_since ?? null, inactiveReason: f?.ineligible_reason ?? null,
      orderId: String(r.order_id), orderNumber: a?.order_number ?? null, streamId: a?.stream_id ?? null, paymentRef: pay.get(r.order_id)?.stripe_payment_intent_id ?? null, paidAt: a?.paid_at ?? null, side: String(r.side), reason: String(r.reason ?? ""),
      seller: people.get(a?.seller_id)?.username ?? null, buyer: people.get(a?.buyer_id)?.username ?? null, sellerId: a?.seller_id ?? null, buyerId: a?.buyer_id ?? null,
      agreementVersion: (r.side === "seller" ? a?.seller_agreement_version : a?.buyer_agreement_version) ?? null, saleCents: n(a?.merch_cents), commissionCents: n(a?.final_commission_cents),
      grossCents: gross, reversedCents: rev, netCents: gross - rev, provisionalCents: n(r.provisional_cents), heldCents: n(r.reconciled_cents), transferredCents: n(r.transferred_cents),
      afterCutoff: !!(f?.ineligible_since && a?.paid_at && Date.parse(a.paid_at) >= Date.parse(f.ineligible_since)), recordedAt: String(r.first_at) };
  }) };
}
function filterContributions(rows: Contribution[], f: AccountFilter): Contribution[] {
  const q = f.q.trim().toLowerCase(), from = f.from ? Date.parse(f.from) : null, to = f.to ? Date.parse(f.to) + 86_399_999 : null;
  return rows.filter((r) => {
    if (f.reason && r.reason !== f.reason) return false;
    if (f.status && r.founderStatus !== f.status) return false;
    if (f.tier && r.tier !== f.tier) return false;
    if (f.founderId && r.founderId !== f.founderId) return false;
    const t = r.paidAt ? Date.parse(r.paidAt) : Date.parse(r.recordedAt);
    if (from !== null && t < from) return false;
    if (to !== null && t > to) return false;
    if (f.minCents !== null && r.netCents < f.minCents) return false;
    if (f.maxCents !== null && r.netCents > f.maxCents) return false;
    if (!q) return true;
    const hay = [r.founderName, r.founderUsername, r.usernameAtJoin, r.founderId, `#${r.founderNumber}`, String(r.founderNumber), r.seller, r.buyer, r.sellerId, r.buyerId, r.orderId, r.orderNumber, r.streamId, r.paymentRef, r.reason, r.founderStatus, r.tier,
      r.agreementVersion !== null ? `v${r.agreementVersion}` : "", (r.netCents / 100).toFixed(2), (r.paidAt ?? "").slice(0, 10)].map((v) => String(v ?? "").toLowerCase());
    return q.split(/\s+/).every((tok) => hay.some((h) => h.includes(tok)));
  });
}
const sumBy = (rows: Contribution[]) => rows.reduce((a, r) => ({ count: a.count + 1, grossCents: a.grossCents + r.grossCents, reversedCents: a.reversedCents + r.reversedCents, netCents: a.netCents + r.netCents, provisionalCents: a.provisionalCents + r.provisionalCents, heldCents: a.heldCents + r.heldCents, transferredCents: a.transferredCents + r.transferredCents }),
  { count: 0, grossCents: 0, reversedCents: 0, netCents: 0, provisionalCents: 0, heldCents: 0, transferredCents: 0 });
function groupByFounder(rows: Contribution[]) {
  const m = new Map<string, Contribution[]>();
  for (const r of rows) m.set(r.founderId, [...(m.get(r.founderId) ?? []), r]);
  return [...m.entries()].map(([founderId, list]) => { const h = list[0]!; return { founderId, founderNumber: h.founderNumber, tier: h.tier, name: h.founderName, username: h.founderUsername, usernameAtJoin: h.usernameAtJoin, status: h.founderStatus, inactiveSince: h.inactiveSince, inactiveReason: h.inactiveReason,
    reasons: uniq(list.map((r) => r.reason)), sellers: uniq(list.filter((r) => r.side === "seller").map((r) => r.seller ?? r.sellerId ?? "")), buyers: uniq(list.filter((r) => r.side === "buyer").map((r) => r.buyer ?? r.buyerId ?? "")),
    afterCutoffCents: list.filter((r) => r.afterCutoff).reduce((a, r) => a + r.netCents, 0), ...sumBy(list) }; }).sort((a, b) => b.netCents - a.netCents);
}

/** The company-owned PullBid Founder Account: position, contribution history grouped by original founder, transfers. Search and filters run on the server; the filtered subtotal is separate from the account totals. */
export async function ownerAccount(actor: string, f: AccountFilter) {
  if (!(await isOwner(actor))) return null;
  const s = await settings();
  if (!s) return { installed: false as const };
  const [c, position, transfers, funding] = await Promise.all([contributions(), db.rpc("founder_company_position"),
    db.from("founder_company_transfers").select("*").order("created_at", { ascending: false }).limit(200), db.from("founder_company_funding").select("id,amount_cents,provider_ref,confirmed_at,note").order("confirmed_at", { ascending: false }).limit(200)]);
  const hit = filterContributions(c.rows, f), size = 50, page = Math.max(0, f.page);
  const filtered = !!(f.q.trim() || f.reason || f.status || f.tier || f.from || f.to || f.founderId || f.minCents !== null || f.maxCents !== null);
  if (f.q.trim()) await log(actor, "search", "founder_account", { length: f.q.trim().length, filters: Object.entries(f).filter(([k, v]) => k !== "q" && k !== "page" && v !== null && v !== "").map(([k]) => k) });
  return { installed: true as const, position: (position.data ?? {}) as Record<string, number>, payoutsEnabled: s.payouts_enabled, floorCents: n(s.emergency_floor_cents), complete: c.complete,
    account: sumBy(c.rows), filtered, subtotal: sumBy(hit), page, pages: Math.max(1, Math.ceil(hit.length / size)), rows: hit.slice(page * size, page * size + size), groups: groupByFounder(hit).slice(0, 200),
    transfers: ((transfers.data ?? []) as any[]).map((t) => ({ id: String(t.id), amountCents: n(t.amount_cents), status: String(t.status), reason: String(t.reason), freeBeforeCents: n(t.free_before_cents), floorCents: n(t.floor_cents), providerRef: t.provider_ref ?? null, at: String(t.created_at), sources: (t.sources ?? []) as { source_founder_id: string; order_id: string; side: string; reason: string; cents: number }[] })),
    funding: ((funding.data ?? []) as any[]).map((x) => ({ id: String(x.id), amountCents: n(x.amount_cents), providerRef: String(x.provider_ref), confirmedAt: String(x.confirmed_at), note: x.note ?? null })), asOf: new Date().toISOString() };
}

type StatementRow = StatementEntry & { founderName: string | null; founderUsername: string | null; founderNumber: number | null; orderNumber: string | null; saleCents: number | null; commissionCents: number | null;
  commissionAtPaymentCents: number | null; shareBps: number | null; paidAt: string | null; seller: string | null; buyer: string | null; agreementVersion: number | null };
/** Every entry of the company account in ledger order with the founder and the original sale beside it. Reads only; never posts. */
async function statementRows(): Promise<{ rows: StatementRow[]; complete: boolean }> {
  const led = await all<any>((a, b) => db.from("founder_ledger").select("seq,kind,from_bucket,to_bucket,amount_cents,reason,side,order_id,source_founder_id,transfer_id,provider_ref,created_at,row_hash").eq("account", "company").order("seq", { ascending: true }).range(a, b));
  const entries = buildStatement(led.rows.map((l): CompanyLine => ({ seq: n(l.seq), kind: String(l.kind), from: l.from_bucket ?? null, to: l.to_bucket ?? null, amountCents: n(l.amount_cents), reason: String(l.reason ?? ""), side: l.side ?? null,
    orderId: l.order_id ?? null, founderId: l.source_founder_id ?? null, transferId: l.transfer_id ?? null, providerRef: l.provider_ref ?? null, at: String(l.created_at), hash: String(l.row_hash ?? "") })));
  const founderIds = uniq(entries.map((e) => e.founderId ?? "")), sales = await byIdOrders(uniq(entries.map((e) => e.orderId ?? "")));
  const founders = await byId("founders", "user_id,founder_no,username_at_join", founderIds);
  const people = await byId("profiles", "id,username,full_name", [...founderIds, ...[...sales.values()].flatMap((a) => [a.buyer_id, a.seller_id])]);
  return { complete: led.complete, rows: entries.map((e) => {
    const a = e.orderId ? sales.get(e.orderId) : null, f = e.founderId ? founders.get(e.founderId) : null, who = e.founderId ? people.get(e.founderId) : null;
    return { ...e, founderName: who?.full_name ?? null, founderUsername: who?.username ?? f?.username_at_join ?? null, founderNumber: f ? n(f.founder_no) : null, orderNumber: a?.order_number ?? null,
      saleCents: a ? n(a.merch_cents) : null, commissionCents: a ? n(a.final_commission_cents) : null, commissionAtPaymentCents: a ? n(a.commission_at_payment_cents) : null,
      shareBps: a ? n(e.side === "buyer" ? a.buyer_bps : a.seller_bps) : null, paidAt: a?.paid_at ?? null, seller: a ? people.get(a.seller_id)?.username ?? null : null, buyer: a ? people.get(a.buyer_id)?.username ?? null : null,
      agreementVersion: a ? (e.side === "buyer" ? a.buyer_agreement_version : a.seller_agreement_version) ?? null : null };
  }) };
}
const statementWords = (e: StatementRow) => [e.founderName ?? "", e.founderUsername ?? "", e.founderNumber !== null ? `#${e.founderNumber}` : "", e.orderNumber ?? "", e.orderId ?? ""];
/** The Founder Account as a statement, newest first. Owner only; the search and every filter run on the server and totals never depend on the filter. */
export async function ownerStatement(actor: string, f: AccountFilter, type: string) {
  if (!(await isOwner(actor))) return null;
  if (!(await settings())) return { installed: false as const };
  const all_ = await statementRows(), size = 25, page = Math.max(0, f.page);
  const hit = filterStatement(all_.rows, { q: f.q, reason: f.reason, type, from: f.from, to: f.to, founderId: f.founderId }, statementWords).reverse();
  const seen = new Map<string, { id: string; number: number | null; name: string | null; username: string | null }>();
  for (const r of all_.rows) if (r.founderId && !seen.has(r.founderId)) seen.set(r.founderId, { id: r.founderId, number: r.founderNumber, name: r.founderName, username: r.founderUsername });
  if (f.q.trim()) await log(actor, "search", "founder_statement", { length: f.q.trim().length });
  return { installed: true as const, totals: statementTotals(all_.rows), complete: all_.complete, filtered: !!(f.q.trim() || f.reason || type || f.from || f.to || f.founderId), count: hit.length,
    creditsCents: hit.reduce((a, r) => a + Math.max(0, r.amountCents), 0), debitsCents: hit.reduce((a, r) => a + Math.max(0, -r.amountCents), 0),
    page, pages: Math.max(1, Math.ceil(hit.length / size)), rows: hit.slice(page * size, page * size + size), founders: [...seen.values()].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)), asOf: new Date().toISOString() };
}

/** Switching any part of the program on needs the server release setting, which is only set after the legal, tax, funding and profitability gates are approved. */
export const founderProgramReleased = () => process.env["FOUNDER_PROGRAM_RELEASED"] === "true";
export async function ownerSetSettings(actor: string, patch: Record<string, boolean | number>, reason: string) {
  await requireOwner(actor);
  // Applications and referral links are not money features, so the Owner can open them at any time. Earnings, payouts, spins and bonuses stay locked.
  const moneyOn = Object.entries(patch).some(([k, v]) => v === true && k !== "enrollment_open" && k !== "referrals_enabled");
  if (!founderProgramReleased() && moneyOn) return { ok: false as const, message: "Earnings, payouts, spins and bonuses are locked until their launch approvals are recorded. Applications, referral links, thresholds and limits can be changed now." };
  const r = await db.rpc("founder_set_settings", { _actor: actor, _patch: patch, _reason: reason });
  if (r.error) throw new Error(r.error.message?.includes("violates check") ? "That value is outside the allowed range." : "The settings could not be saved.");
  return { ok: true as const };
}
export async function ownerPublishAgreement(actor: string, title: string, body: string, effectiveAt: string) {
  await requireOwner(actor);
  const r = await db.rpc("founder_publish_agreement", { _actor: actor, _title: title, _body: body, _effective_at: effectiveAt });
  if (r.error) throw new Error("The terms could not be published.");
  const out = (r.data ?? {}) as Record<string, unknown>;
  if (out["ok"] === true) return { ok: true as const, version: n(out["version"]) };
  return { ok: false as const, message: out["reason"] === "notice_too_short" ? `A change needs at least ${n(out["days"])} days notice before it takes effect.` : out["reason"] === "text_required" ? "Add a title and the full text." : "The effective date must be after the previous version's." };
}
export async function ownerFounderAction(actor: string, founderId: string, action: "fraud_hold" | "clear_hold" | "terminate_fraud" | "reinstate" | "revoke_recognition" | "restore_recognition", reason: string) {
  await requireOwner(actor);
  const r = await db.rpc("founder_owner_action", { _actor: actor, _founder: founderId, _action: action, _reason: reason });
  if (r.error) throw new Error("That action could not be completed.");
  const out = (r.data ?? {}) as Record<string, unknown>;
  return out["ok"] === true ? { ok: true as const } : { ok: false as const, message: out["reason"] === "reason_required" ? "Give a reason of at least five characters." : out["reason"] === "not_terminated" ? "Only a founder whose participation has ended can be reinstated." : out["reason"] === "not_on_hold" ? "This founder is not under review." : "That action is not available." };
}
export async function ownerVoidReferral(actor: string, referredId: string, status: "void_fraud" | "void_related", reason: string) {
  await requireOwner(actor);
  const r = await db.rpc("founder_void_referral", { _referred: referredId, _status: status, _actor: actor, _reason: reason });
  if (r.error) throw new Error("The referral could not be voided.");
  return { ok: true as const, sales: n(r.data) };
}
export async function ownerSetVerification(actor: string, founderId: string, patch: { identityVerified?: boolean; taxStatus?: "not_collected" | "collected" | "verified"; payoutVerified?: boolean }, reason: string) {
  await requireOwner(actor);
  const now = new Date().toISOString(), upd: Record<string, unknown> = {};
  if (patch.identityVerified !== undefined) upd["identity_verified_at"] = patch.identityVerified ? now : null;
  if (patch.taxStatus) upd["tax_status"] = patch.taxStatus;
  if (patch.payoutVerified !== undefined) upd["payout_verified_at"] = patch.payoutVerified ? now : null;
  const r = await db.from("founders").update(upd).eq("user_id", founderId);
  if (r.error) throw new Error("The verification record could not be saved.");
  await log(actor, "verification_updated", founderId, { ...patch, reason });
  return { ok: true as const };
}
/** In this build every Owner transfer is a simulation: it plans which contributions would move and moves nothing. */
export async function ownerSimulateTransfer(actor: string, amountCents: number, reason: string, key: string) {
  await requireOwner(actor);
  const r = await db.rpc("founder_company_transfer", { _actor: actor, _amount: amountCents, _reason: reason, _idem: `${actor}:${key}`, _simulate: true });
  if (r.error) throw new Error("The transfer could not be simulated.");
  const out = (r.data ?? {}) as Record<string, any>;
  if (out["ok"] === true) return { ok: true as const, id: String(out["id"]), sources: (out["sources"] ?? []) as { source_founder_id: string; order_id: string; side: string; reason: string; cents: number }[] };
  const why: Record<string, string> = { reason_required: "Give a reason of at least five characters.", exceeds_free_funds: `Only ${(n(out["free_cents"]) / 100).toFixed(2)} dollars are reconciled, company-owned and above the emergency floor.`, deficit_must_be_resolved: "A deficit must be resolved before any transfer." };
  return { ok: false as const, message: why[String(out["reason"])] ?? "The transfer is not available." };
}
export async function ownerDecideCase(actor: string, caseId: string, status: "cleared" | "confirmed" | "granted" | "denied", resolution: string) {
  await requireOwner(actor);
  const r = await db.from("founder_cases").update({ status, resolution, decided_by: actor, decided_at: new Date().toISOString() }).eq("id", caseId).eq("status", "open").select("id,founder_id");
  if (r.error || !(r.data ?? []).length) throw new Error("The case could not be updated.");
  await log(actor, `case_${status}`, (r.data as any[])[0].founder_id, { case_id: caseId });
  return { ok: true as const };
}
export async function ownerLists(actor: string) {
  await requireOwner(actor);
  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const [cases, withdrawals, reports, versions, decisions, expiring, history, taxRows] = await Promise.all([
    db.from("founder_cases").select("*").order("opened_at", { ascending: false }).limit(200),
    db.from("founder_withdrawals").select("*").order("requested_at", { ascending: false }).limit(200),
    db.from("founder_reports").select("id,report_no,kind,format,founder_id,filters,as_of,row_count,content_sha256,actor_id,created_at,legal_hold").order("created_at", { ascending: false }).limit(200),
    db.from("founder_agreement_versions").select("version,title,body,body_sha256,published_at,effective_at").order("version", { ascending: false }),
    all<any>((a, b) => db.from("founder_agreement_decisions").select("founder_id,version,decision,decided_at").order("id", { ascending: true }).range(a, b)),
    db.from("founder_referrals").select("referred_user_id,founder_id,username_at_attribution,attributed_at,last_purchase_at,last_sale_at,buyer_warn_stage,seller_warn_stage,buyer_expired_at,seller_expired_at,status").or("buyer_warn_stage.gt.0,seller_warn_stage.gt.0,buyer_expired_at.not.is.null,seller_expired_at.not.is.null").order("attributed_at", { ascending: false }).limit(500),
    db.from("founder_program_settings_history").select("id,changed_at,changed_by,reason,before,after").order("id", { ascending: false }).limit(100),
    all<any>((a, b) => db.from("founders").select("user_id,founder_no,tier,identity_verified_at,tax_status,payout_verified_at,termination_effective_at,financial_status").order("founder_no").range(a, b)),
  ]);
  const founders = new Map<string, any>(taxRows.rows.map((f) => [f.user_id, f]));
  const latest = new Map<string, string>();
  for (const d of decisions.rows) latest.set(`${d.founder_id}:${d.version}`, String(d.decision));
  const active = taxRows.rows.filter((f) => f.financial_status !== "terminated").length;
  return {
    cases: ((cases.data ?? []) as any[]).map((c) => ({ id: String(c.id), kind: String(c.kind), status: String(c.status), founderId: String(c.founder_id), founderNumber: n(founders.get(c.founder_id)?.founder_no), summary: String(c.summary), resolution: c.resolution ?? null, openedAt: String(c.opened_at), decidedAt: c.decided_at ?? null })),
    withdrawals: ((withdrawals.data ?? []) as any[]).map((w) => ({ id: String(w.id), founderId: String(w.founder_id), founderNumber: n(founders.get(w.founder_id)?.founder_no), amountCents: n(w.amount_cents), status: String(w.status), finalPayout: w.final_payout === true, simulated: w.simulated === true, providerRef: w.provider_ref ?? null, requestedAt: String(w.requested_at), settledAt: w.settled_at ?? null })),
    reports: ((reports.data ?? []) as any[]).map((r) => ({ id: String(r.id), number: n(r.report_no), kind: String(r.kind), format: String(r.format), founderNumber: r.founder_id ? n(founders.get(r.founder_id)?.founder_no) : null, asOf: String(r.as_of), rows: n(r.row_count), sha256: String(r.content_sha256), at: String(r.created_at), legalHold: r.legal_hold === true })),
    agreements: ((versions.data ?? []) as any[]).map((v) => ({ version: n(v.version), title: String(v.title), body: String(v.body), sha256: String(v.body_sha256), publishedAt: String(v.published_at), effectiveAt: String(v.effective_at),
      accepted: [...latest.entries()].filter(([k, d]) => k.endsWith(`:${v.version}`) && d === "accepted").length, declined: [...latest.entries()].filter(([k, d]) => k.endsWith(`:${v.version}`) && d === "declined").length, founders: active })),
    expiration: ((expiring.data ?? []) as any[]).map((r) => ({ referredId: String(r.referred_user_id), founderId: String(r.founder_id), founderNumber: n(founders.get(r.founder_id)?.founder_no), username: r.username_at_attribution ?? null, attributedAt: String(r.attributed_at), lastPurchaseAt: r.last_purchase_at ?? null, lastSaleAt: r.last_sale_at ?? null, buyingStage: n(r.buyer_warn_stage), sellingStage: n(r.seller_warn_stage), buyingExpiredAt: r.buyer_expired_at ?? null, sellingExpiredAt: r.seller_expired_at ?? null, status: String(r.status) })),
    ending: taxRows.rows.filter((f) => f.termination_effective_at && f.financial_status === "final_warning" && f.termination_effective_at <= soon).map((f) => ({ founderId: String(f.user_id), founderNumber: n(f.founder_no), effectiveAt: String(f.termination_effective_at) })),
    settingsHistory: ((history.data ?? []) as any[]).map((h) => { const before = h.before ?? {}, after = h.after ?? {}; return { id: n(h.id), at: String(h.changed_at), reason: h.reason ?? null, changes: Object.keys(after).filter((k) => !["updated_at", "updated_by", "update_reason"].includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => ({ key: k, from: before[k], to: after[k] })) }; }),
    tax: { total: taxRows.rows.length, identityVerified: taxRows.rows.filter((f) => f.identity_verified_at).length, taxVerified: taxRows.rows.filter((f) => f.tax_status === "verified").length, taxCollected: taxRows.rows.filter((f) => f.tax_status === "collected").length, payoutVerified: taxRows.rows.filter((f) => f.payout_verified_at).length },
  };
}

// ---------------------------------------------------------------- reports
export type ReportSection = { name: string; columns: string[]; rows: (string | number | null)[][]; sha256?: string };
export type ReportDataset = { title: string; kind: string; asOf: string; range: string; confidentiality: string; filters: Record<string, string | number | null>; summary: [string, string][]; sections: ReportSection[]; manifest: { section: string; rows: number; sha256: string }[] };
const money = (c: number) => (c / 100).toFixed(2);
const day = (s: string | null | undefined) => (s ? String(s).slice(0, 19).replace("T", " ") + " UTC" : "");
const contributionCols = ["Recorded", "Paid", "Founder #", "Founder", "Username", "Status", "Inactive since", "Reason", "Side", "Seller", "Buyer", "Order", "Show", "Payment ref", "Terms", "Commission", "Contributed", "Reversed", "Net", "Provisional", "Held", "Transferred", "After cutoff"];
const contributionRow = (r: Contribution) => [day(r.recordedAt), day(r.paidAt), r.founderNumber, r.founderName ?? "", r.founderUsername ?? r.usernameAtJoin ?? "", r.founderStatus, day(r.inactiveSince), r.reason, r.side, r.seller ?? "", r.buyer ?? "", r.orderNumber ?? r.orderId, r.streamId ?? "", r.paymentRef ?? "", r.agreementVersion ?? "", money(r.commissionCents), money(r.grossCents), money(r.reversedCents), money(r.netCents), money(r.provisionalCents), money(r.heldCents), money(r.transferredCents), r.afterCutoff ? "yes" : "no"];

async function accountDataset(actor: string, kind: "full_account" | "filtered_search", f: AccountFilter): Promise<ReportDataset> {
  const a = await ownerAccount(actor, { ...f, q: kind === "full_account" ? "" : f.q, page: 0 });
  if (!a || !a.installed) throw new Error("The Founder Account could not be read.");
  const c = await contributions(), rows = kind === "full_account" ? c.rows : filterContributions(c.rows, f), sub = sumBy(rows), p = a.position;
  const founderNo = new Map(c.rows.map((r) => [r.founderId, r.founderNumber]));
  const st = await statementRows(), stRows = kind === "full_account" ? st.rows : filterStatement(st.rows, { q: f.q, reason: f.reason, type: "", from: f.from, to: f.to, founderId: f.founderId }, statementWords), tot = statementTotals(st.rows);
  return finish({ title: kind === "full_account" ? "PullBid Founder Account: full report" : "PullBid Founder Account: filtered search", kind, asOf: a.asOf,
    range: f.from || f.to ? `${f.from ?? "start"} to ${f.to ?? "today"}` : "All dates", confidentiality: "Confidential. Owner only. Company-owned savings are separate from money owed to founders.", filters: kind === "full_account" ? {} : { q: f.q, reason: f.reason, status: f.status, tier: f.tier, from: f.from, to: f.to, founderId: f.founderId, minCents: f.minCents, maxCents: f.maxCents },
    summary: [["Lifetime contributed (gross)", money(n(p["lifetime_gross_cents"]))], ["Lifetime reversed", money(n(p["lifetime_reversed_cents"]))], ["Lifetime net", money(n(p["lifetime_net_cents"]))], ["Provisional (not yet reconciled)", money(n(p["provisional_cents"]))],
      ["Reconciled and held", money(n(p["reconciled_cents"]))], ["Transferred to operating account", money(n(p["transferred_cents"]))], ["Emergency floor", money(n(p["floor_cents"]))], ["Free above the floor", money(n(p["free_cents"]))], ["Deficit", money(n(p["deficit_cents"]))],
      ["Owed to founders (separate liability)", money(n(p["founder_liabilities_cents"]))], ["Provider-confirmed funding", money(n(p["provider_funded_cents"]))], ["Ledger-only (unfunded)", money(n(p["unfunded_cents"]))],
["Account balance", money(tot.balanceCents)], ["Pending balance", money(tot.pendingCents)], ["Available balance", money(tot.availableCents)], ["Contributions this month (net, Eastern Time)", money(tot.monthContributedCents)], ["Statement entries in this report", String(stRows.length)],
            ["Rows in this report", String(sub.count)], ["Subtotal of this report (net)", money(sub.netCents)], ["Records complete", c.complete ? "yes" : "no: most recent 20,000 only"]],
    sections: [
      { name: "Account statement", columns: ["Reference", "Date (Eastern Time)", "Founder", "Username", "Founder #", "Reason", "Type", "Order", "Original commission", "Amount", "Pending", "Available", "Balance", "Status"],
        rows: stRows.map((r) => [r.reference, easternTime(r.at), r.founderName ?? "", r.founderUsername ? `@${r.founderUsername}` : "", r.founderNumber ?? "", r.reasonLabel, r.typeLabel, r.orderNumber ?? r.orderId ?? "", r.commissionCents !== null ? money(r.commissionCents) : "", signedMoney(r.amountCents), money(r.pendingCents), money(r.availableCents), money(r.balanceCents), r.status]) },
      { name: "By original founder", columns: ["Founder #", "Founder", "Username", "Status", "Inactive since", "Reasons", "Sales", "Contributed", "Reversed", "Net", "Held", "Transferred", "After cutoff"], rows: groupByFounder(rows).map((g) => [g.founderNumber, g.name ?? "", g.username ?? g.usernameAtJoin ?? "", g.status, day(g.inactiveSince), g.reasons.join(", "), g.count, money(g.grossCents), money(g.reversedCents), money(g.netCents), money(g.heldCents), money(g.transferredCents), money(g.afterCutoffCents)]) },
      { name: "Contributions", columns: contributionCols, rows: rows.map(contributionRow) },
      { name: "Owner transfers", columns: ["Date", "Transfer", "Status", "Amount", "Reason", "Provider ref", "Free before", "Floor"], rows: a.transfers.map((t) => [day(t.at), t.id, t.status, money(t.amountCents), t.reason, t.providerRef ?? "", money(t.freeBeforeCents), money(t.floorCents)]) },
      { name: "Transfer sources", columns: ["Transfer", "Founder #", "Order", "Side", "Reason", "Amount"], rows: a.transfers.flatMap((t) => t.sources.map((s) => [t.id, founderNo.get(s.source_founder_id) ?? "", s.order_id, s.side, s.reason, money(n(s.cents))])) },
      { name: "Funding confirmations", columns: ["Confirmed", "Provider ref", "Amount", "Note"], rows: a.funding.map((x) => [day(x.confirmedAt), x.providerRef, money(x.amountCents), x.note ?? ""]) },
    ] });
}
async function founderDataset(actor: string, founderId: string, evidence: boolean): Promise<ReportDataset> {
  const d = await ownerFounder(actor, founderId);
  if (!d) throw new Error("Founder not found.");
  const f = d.founder, b = d.balances;
  const sections: ReportSection[] = [
    { name: "Referrals", columns: ["Member", "Name at referral", "Referred", "Status", "First purchase", "Last purchase", "Buying expired", "First sale", "Last sale", "Selling expired", "Sales", "Sale value", "Commission", "Earned", "To company"], rows: d.referrals.map((r) => [r.username ?? r.id, r.usernameAtAttribution ?? "", day(r.attributedAt), r.status, day(r.firstPurchaseAt), day(r.lastPurchaseAt), day(r.buyingExpiredAt), day(r.firstSaleAt), day(r.lastSaleAt), day(r.sellingExpiredAt), r.selling.orders + r.buying.orders, money(r.selling.saleCents + r.buying.saleCents), money(r.selling.commissionCents + r.buying.commissionCents), money(r.selling.founderCents + r.buying.founderCents), money(r.selling.companyCents + r.buying.companyCents)]) },
    { name: "Sales", columns: ["Paid", "Order", "Show", "Seller", "Buyer", "Eligible", "Why not", "Sale", "Commission at payment", "Final commission", "Seller side", "Seller-side earned", "Seller-side to company", "Buyer side", "Buyer-side earned", "Buyer-side to company", "Terms", "State", "Delivered", "Reconciled", "Release", "Released"],
      rows: d.sales.map((s) => [day(s.paidAt), s.orderNumber ?? s.orderId, s.streamId ?? "", s.seller ?? s.sellerId, s.buyer ?? s.buyerId, s.eligible ? "yes" : "no", s.ineligibleReason ?? "", money(s.saleCents), money(s.commissionAtPaymentCents), money(s.commissionCents), s.sellerFounderId === founderId ? s.sellerState : "other", s.sellerFounderId === founderId ? money(s.sellerFounderCents) : "", s.sellerFounderId === founderId ? money(s.sellerCompanyCents) : "", s.buyerFounderId === founderId ? s.buyerState : "other", s.buyerFounderId === founderId ? money(s.buyerFounderCents) : "", s.buyerFounderId === founderId ? money(s.buyerCompanyCents) : "", s.agreementVersion ?? "", s.state, day(s.deliveredAt), day(s.reconciledAt), day(s.releaseAt), day(s.releasedAt)]) },
    { name: "Ledger", columns: ["Line", "Date", "Account", "Kind", "From", "To", "Amount", "Reason", "Order", "Side", "Provider ref", "Transfer", "Hash"], rows: d.ledger.map((l) => [l.seq, day(l.at), l.account, l.kind, l.from ?? "", l.to ?? "", money(l.amountCents), l.reason, l.orderId ?? "", l.side ?? "", l.providerRef ?? "", l.transferId ?? "", l.hash]) },
    { name: "Withdrawals", columns: ["Requested", "Amount", "Status", "Final payout", "Simulated", "Provider ref", "Settled"], rows: d.withdrawals.map((w) => [day(w.requestedAt), money(w.amountCents), w.status, w.finalPayout ? "yes" : "no", w.simulated ? "yes" : "no", w.providerRef ?? "", day(w.settledAt)]) },
    { name: "Status history", columns: ["Effective", "From", "To", "Reason", "Month", "Recorded"], rows: d.statusHistory.map((e) => [day(e.effectiveAt), e.from ?? "", e.to, e.reason, e.month ?? "", day(e.recordedAt)]) },
    { name: "Monthly results", columns: ["Month", "New referrals", "Buyers", "Sellers", "Referred sales", "Recent conversion", "Qualified", "Before", "After", "Effective"], rows: d.months.map((m) => [m.month.slice(0, 7), m.newReferrals, m.purchasers, m.sellers, money(m.salesCents), m.convertedRecently ? "yes" : "no", m.qualified ? "yes" : "no", m.statusBefore, m.statusAfter, day(m.effectiveAt)]) },
    { name: "Agreements", columns: ["Version", "Decision", "Decided", "Text fingerprint"], rows: d.agreements.history.map((h: any) => [n(h.version), String(h.decision), day(h.decided_at), String(h.body_sha256)]) },
    { name: "Notices", columns: ["Sent", "Kind", "Effective", "In-app delivered", "Text"], rows: d.notices.map((x) => [day(x.at), x.kind, day(x.effectiveAt), x.inApp ? "yes" : "no", x.body]) },
  ];
  if (evidence) sections.push(
    { name: "Cases", columns: ["Opened", "Kind", "Status", "Summary", "Resolution", "Decided"], rows: d.cases.map((c) => [day(c.openedAt), c.kind, c.status, c.summary, c.resolution ?? "", day(c.decidedAt)]) },
    { name: "Audit trail", columns: ["Date", "Action", "Actor", "Details"], rows: d.audit.map((a) => [day(a.at), a.action, a.actorId ?? "system", JSON.stringify(a.details)]) });
  return finish({ title: `${evidence ? "Founder evidence package" : "Founder report"}: #${f.number} ${f.name ?? f.username ?? f.usernameAtJoin ?? ""}`.trim(), kind: evidence ? "evidence_package" : "founder", asOf: d.asOf, range: "All dates", confidentiality: "Confidential. Owner only.", filters: { founderId },
    summary: [["Founder number", `#${f.number}`], ["Tier", f.tier], ["Legal name", f.name ?? ""], ["Username", f.username ?? ""], ["Username when joined", f.usernameAtJoin ?? ""], ["Founder ID", f.id], ["Joined", day(f.joinedAt)], ["Financial status", f.status], ["Status since", day(f.statusSince)],
      ["Not eligible since", day(f.ineligibleSince)], ["Reason", f.ineligibleReason ?? ""], ["Termination effective", day(f.terminationEffectiveAt)], ["Lifetime earned", money(b.lifetimeCents)], ["Pending", money(b.pendingCents)], ["Available", money(b.availableCents)], ["Processing", money(b.processingCents)],
      ["Paid", money(b.paidCents)], ["Reversed", money(b.reversedCents)], ["Owed back", money(b.owedCents)], ["Contributed to company savings", money(d.companyContributedCents)], ["Of that, transferred", money(d.companyTransferredCents)], ["Identity verified", f.identityVerified ? "yes" : "no"], ["Tax details", f.taxStatus], ["Payout verified", f.payoutVerified ? "yes" : "no"]], sections });
}
function finish(d: Omit<ReportDataset, "manifest">): ReportDataset {
  const sections = d.sections.map((s) => ({ ...s, sha256: sha(JSON.stringify([s.columns, s.rows])) }));
  return { ...d, sections, manifest: sections.map((s) => ({ section: s.name, rows: s.rows.length, sha256: s.sha256 })) };
}
export type FounderReport = { id: string; number: number; format: "pdf" | "xlsx" | "csv"; sha256: string; createdAt: string; verified: boolean; dataset: ReportDataset };
/** Builds a report from the records as they are now, stores the exact data with its fingerprint and logs who exported it. The file is produced from this stored data, so it can be produced again later, identically. */
export async function ownerCreateReport(actor: string, o: { kind: "full_account" | "filtered_search" | "founder" | "evidence_package"; format: "pdf" | "xlsx" | "csv"; founderId: string | null; filter: AccountFilter }): Promise<FounderReport> {
  await requireOwner(actor);
  const dataset = o.kind === "founder" || o.kind === "evidence_package" ? await founderDataset(actor, o.founderId ?? "", o.kind === "evidence_package") : await accountDataset(actor, o.kind, o.filter);
  const text = canonicalReportJson(dataset), hash = sha(text);
  const r = await db.from("founder_reports").insert({ kind: o.kind, format: o.format, founder_id: o.founderId, filters: dataset.filters, as_of: dataset.asOf, row_count: dataset.sections.reduce((a, s) => a + s.rows.length, 0), content_sha256: hash, dataset, actor_id: actor }).select("id,report_no,created_at").single();
  if (r.error) throw new Error("The report could not be saved.");
  await log(actor, "report_exported", o.founderId ?? "founder_account", { report_no: r.data.report_no, kind: o.kind, format: o.format, sha256: hash });
  return { id: String(r.data.id), number: n(r.data.report_no), format: o.format, sha256: hash, createdAt: String(r.data.created_at), verified: true, dataset };
}
export async function ownerGetReport(actor: string, id: string, format: "pdf" | "xlsx" | "csv"): Promise<FounderReport> {
  await requireOwner(actor);
  const r = await db.from("founder_reports").select("id,report_no,content_sha256,dataset,created_at").eq("id", id).maybeSingle();
  if (r.error || !r.data) throw new Error("Report not found.");
  await log(actor, "report_retrieved", id, { report_no: r.data.report_no, format });
  // jsonb storage does not keep key order, so the stored data is checked section by section against its own manifest
  const d = r.data.dataset as ReportDataset;
  const verified = sha(canonicalReportJson(d)) === String(r.data.content_sha256)
    && d.sections.every((s) => sha(JSON.stringify([s.columns, s.rows])) === d.manifest.find((m) => m.section === s.name)?.sha256);
  return { id: String(r.data.id), number: n(r.data.report_no), format, sha256: String(r.data.content_sha256), createdAt: String(r.data.created_at), verified, dataset: d };
}
