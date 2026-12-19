// Server-only: records postage a seller owes, keeps it from that seller's own earnings, and reads it back.
// Every money step is a database function (release-candidates/seller-postage-collection); this file only calls
// them. A problem here never blocks a label, a refund or a withdrawal: the Owner is alerted instead.
import { sellerPostageOwed, postageTotals, type PostageCharge, type PostageOverview, type PostageOwed, type PostageView } from "./sellerPostage";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const notInstalled = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "42883" || e?.code === "PGRST205" || e?.code === "42P01";
const n = (v: unknown) => Math.round(Number(v ?? 0)) || 0;
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;
export const postageReference = (transactionId: string) => `label:${transactionId}`;
export const SELLER_FUNDED_SOURCES = ["shipping_profile_discount", "shipping_seller_funded"] as const;

async function alertOwner(db: Db, kind: string, orderId: string | null, details: Record<string, unknown>, amountCents?: number) {
  try {
    const { error } = await db.from("financial_integrity_alerts").insert({ severity: "warning", kind, order_id: orderId, details, ...(amountCents != null ? { amount_cents: amountCents } : {}) });
    if (error) console.error("seller postage alert not saved", kind, error.message);
  } catch (e) { console.error("seller postage alert failed", kind, e instanceof Error ? e.message : e); }
}

/** What the seller's own choices took off the buyer's shipping for these orders, from the records written at checkout (newest per order and kind). */
export async function sellerFundedFacts(db: Db, orderIds: string[]): Promise<{ sellerFundedCents: number; sellerFree: boolean }> {
  if (!orderIds.length) return { sellerFundedCents: 0, sellerFree: false };
  const { data, error } = await db.from("shipment_events").select("order_id,source,raw,created_at").in("order_id", orderIds).in("source", [...SELLER_FUNDED_SOURCES]).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error("shipping history could not be read");
  const seen = new Set<string>();
  let sellerFundedCents = 0, sellerFree = false;
  for (const d of (data ?? []) as { order_id: string; source: string; raw: { seller_funded_cents?: unknown; kind?: unknown; free?: unknown } | null }[]) {
    const key = `${d.order_id}:${d.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sellerFundedCents += Math.max(0, n(d.raw?.seller_funded_cents));
    if (d.raw?.kind === "free" || d.raw?.kind === "free_over" || d.raw?.free === true) sellerFree = true;
  }
  return { sellerFundedCents, sellerFree };
}

export type ChargeInput = { orderId: string; environment: "production" | "test"; transactionId: string; postageCents: number; buyerShippingCents: number; sellerFundedCents: number; owed: PostageOwed };
/** Records the seller's part once per postage purchase. The part nobody is shown to owe goes to the Owner for review, never to the seller. */
export async function chargeSellerPostage(db: Db, i: ChargeInput): Promise<"recorded" | "already" | "skipped" | "not_installed" | "failed"> {
  try {
    if (i.owed.reviewCents > 0 && i.environment === "production") await alertOwner(db, "postage_shortfall_for_review", i.orderId, { transaction_id: i.transactionId, reason: "Postage cost more than the buyer's shipping payment and no seller choice explains it." }, i.owed.reviewCents);
    if (!(i.owed.sellerCents > 0) || !i.owed.reason) return "skipped";
    const { data, error } = await db.rpc("seller_postage_charge", {
      _order_id: i.orderId, _environment: i.environment, _reason: i.owed.reason, _postage_cents: i.postageCents, _buyer_paid_cents: i.buyerShippingCents,
      _seller_discount_cents: i.sellerFundedCents, _amount_cents: i.owed.sellerCents, _reference: postageReference(i.transactionId), _explanation: i.owed.explanation,
    });
    if (error) {
      if (notInstalled(error)) return "not_installed";
      await alertOwner(db, "seller_postage_not_recorded", i.orderId, { transaction_id: i.transactionId, error: String(error.message ?? error).slice(0, 200) }, i.owed.sellerCents);
      return "failed";
    }
    const r = (data ?? {}) as { recorded?: boolean; reason?: string };
    return r.recorded ? "recorded" : r.reason === "already" ? "already" : "skipped";
  } catch (e) {
    console.error("seller postage charge failed", i.orderId, e instanceof Error ? e.message : e);
    await alertOwner(db, "seller_postage_not_recorded", i.orderId, { transaction_id: i.transactionId }, i.owed.sellerCents);
    return "failed";
  }
}

/**
 * After a tracked label is bought: what the seller owes of it. The buyer's shipping is counted across the same
 * buyer's other open orders from this seller (one combined package pays shipping on one order), so a seller is
 * never charged for postage the buyer already paid. Giveaway labels (the host's card) and company retail are left out.
 */
export async function chargePackagePostage(db: Db, i: { orderId: string; transactionId: string | null; costCents: number; environment: "production" | "test" | null }): Promise<string> {
  try {
    if (!i.transactionId || !i.environment || !(i.costCents > 0)) return "skipped";
    const { data: o, error } = await db.from("orders").select("id,seller_id,buyer_id,shipping_amount,is_giveaway,company_retail,payment_status").eq("id", i.orderId).maybeSingle();
    if (error || !o || o.is_giveaway || o.company_retail || o.payment_status !== "paid") return "skipped";
    const { data: mates, error: matesError } = await db.from("orders").select("id,shipping_amount").eq("seller_id", o.seller_id).eq("buyer_id", o.buyer_id).eq("payment_status", "paid")
      .neq("id", o.id).is("tracking_number", null).is("label_transaction_id", null).is("envelope_mailed_at", null).not("status", "in", "(cancelled,refunded)").limit(50);
    if (matesError) throw new Error("the buyer's other orders could not be read");
    const all = [o, ...((mates ?? []) as typeof o[])];
    const buyerShippingCents = all.reduce((a: number, x: { shipping_amount?: unknown }) => a + Math.max(0, cents(x.shipping_amount)), 0);
    const facts = await sellerFundedFacts(db, all.map((x: { id: string }) => x.id));
    // Free shipping counts only from the seller's own choice recorded at checkout. A Live show's stored price is not
    // proof (card wins are priced by the card rules and a show without a price stores zero), so that case goes to review.
    const owed = sellerPostageOwed({ postageCents: i.costCents, buyerShippingCents, sellerFundedCents: facts.sellerFundedCents, sellerFree: facts.sellerFree });
    if (!owed) return "skipped";
    return chargeSellerPostage(db, { orderId: o.id, environment: i.environment, transactionId: i.transactionId, postageCents: i.costCents, buyerShippingCents, sellerFundedCents: facts.sellerFundedCents, owed });
  } catch (e) {
    console.error("package postage charge failed", i.orderId, e instanceof Error ? e.message : e);
    await alertOwner(db, "seller_postage_not_recorded", i.orderId, { transaction_id: i.transactionId });
    return "failed";
  }
}

/** Keeps what the seller owes from earnings already released, before a balance is shown or a withdrawal is asked for. Never throws. */
export async function collectSellerPostage(db: Db, sellerId: string, key: string): Promise<number> {
  try {
    const { data, error } = await db.rpc("seller_postage_collect", { _seller: sellerId, _key: key });
    if (error) { if (!notInstalled(error)) console.error("[seller-postage] collect", error.code, error.message); return 0; }
    return n((data as { kept_cents?: unknown } | null)?.kept_cents);
  } catch (e) { console.error("[seller-postage] collect failed", e instanceof Error ? e.message : e); return 0; }
}

/** The carrier confirmed a refund of that postage: the seller's charge for it is cleared and anything kept goes back. Never throws. */
export async function sellerPostageRefunded(db: Db, orderId: string, transactionId: string): Promise<void> {
  try {
    const { error } = await db.rpc("seller_postage_refunded", { _order_id: orderId, _reference: postageReference(transactionId), _refund_cents: null });
    if (error && !notInstalled(error)) await alertOwner(db, "seller_postage_refund_not_recorded", orderId, { transaction_id: transactionId, error: String(error.message ?? error).slice(0, 200) });
  } catch (e) { console.error("[seller-postage] refund failed", e instanceof Error ? e.message : e); }
}

const SETTING = "environment,enabled,dispute_hours,effective_from";
const CHARGE = "id,seller_id,order_id,environment,reason,postage_cents,buyer_paid_cents,seller_discount_cents,original_cents,amount_cents,applied_cents,return_due_cents,explanation,state,dispute_until,dispute_note,decision_note,created_at";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toCharge = (r: any, kept: Map<string, { orderId: string; cents: number }[]>, environment: string): PostageCharge => ({
  id: String(r.id), orderId: String(r.order_id), createdAt: String(r.created_at), reason: r.reason, explanation: String(r.explanation), test: r.environment !== environment,
  postageCents: n(r.postage_cents), buyerPaidCents: n(r.buyer_paid_cents), sellerDiscountCents: n(r.seller_discount_cents), originalCents: n(r.original_cents), amountCents: n(r.amount_cents),
  keptCents: n(r.applied_cents), returnDueCents: n(r.return_due_cents), state: r.state, disputeUntil: String(r.dispute_until), decisionNote: r.decision_note ?? null, keptFrom: kept.get(String(r.id)) ?? [],
});
async function keptByCharge(db: Db, ids: string[]) {
  const kept = new Map<string, { orderId: string; cents: number }[]>();
  if (!ids.length) return kept;
  const { data } = await db.from("seller_postage_applications").select("charge_id,order_id,cents").in("charge_id", ids).gt("cents", 0).limit(1000);
  for (const a of (data ?? []) as { charge_id: string; order_id: string; cents: number }[]) kept.set(a.charge_id, [...(kept.get(a.charge_id) ?? []), { orderId: a.order_id, cents: n(a.cents) }]);
  return kept;
}

/** The seller's own postage charges, read as the signed-in seller so the database decides whose lines these are. */
export async function readMyPostage(userDb: Db, admin: Db, sellerId: string): Promise<PostageView> {
  const { data, error } = await userDb.from("seller_postage_charges").select(CHARGE).eq("seller_id", sellerId).order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (!notInstalled(error)) { console.error("[seller-postage] read", error.code, error.message); throw new Error("Postage charges could not be read."); }
    return { installed: false, charges: [] };
  }
  const { data: s } = await admin.from("seller_postage_settings").select(SETTING).maybeSingle();
  const rows = (data ?? []) as { id: string }[];
  const kept = await keptByCharge(userDb, rows.map((r) => r.id));
  return { installed: true, charges: rows.map((r) => toCharge(r, kept, s?.environment ?? "production")) };
}

const DISPUTE_MESSAGES = ["Please explain the dispute in 10 to 1000 characters.", "Postage charge not found.", "This postage charge cannot be disputed here.", "The time to dispute this postage charge has ended; contact support."];
export async function disputeMyPostage(userDb: Db, chargeId: string, note: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await userDb.rpc("dispute_seller_postage", { _charge: chargeId, _note: note });
  if (!error) return { ok: true };
  if (notInstalled(error)) return { ok: false, message: "Postage reviews aren't available yet." };
  const text = String(error.message ?? "");
  console.error("[seller-postage] dispute", error.code, text);
  return { ok: false, message: DISPUTE_MESSAGES.find((k) => text.includes(k)) ?? "The dispute could not be sent. Please try again." };
}

async function staffRole(userDb: Db, userId: string): Promise<"owner" | "admin" | null> {
  const { data, error } = await userDb.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  if (error) return null;
  const roles = ((data ?? []) as { role: string }[]).map((r) => r.role);
  return roles.includes("owner") ? "owner" : roles.includes("admin") ? "admin" : null;
}
/** Owner and Admins: the collection switch, the totals and the charges waiting for a review. */
export async function readPostageOverview(userDb: Db, admin: Db, userId: string): Promise<PostageOverview | null> {
  const role = await staffRole(userDb, userId);
  if (!role) return null;
  const { data: s, error } = await admin.from("seller_postage_settings").select(SETTING).maybeSingle();
  if (error || !s) { if (error && !notInstalled(error)) throw new Error("Postage collection could not be read."); return { installed: false }; }
  const LIMIT = 2000;
  const { data, error: rowsError } = await admin.from("seller_postage_charges").select(CHARGE).order("created_at", { ascending: false }).limit(LIMIT);
  if (rowsError) throw new Error("Postage charges could not be read.");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = (data ?? []) as any[];
  const all = rows.map((r) => toCharge(r, new Map(), s.environment));
  const waiting = rows.filter((r) => r.state === "disputed" || n(r.return_due_cents) > 0).slice(0, 100);
  const kept = await keptByCharge(admin, waiting.map((r) => String(r.id)));
  const sellerIds = [...new Set(waiting.map((r) => String(r.seller_id)))];
  const { data: names } = sellerIds.length ? await admin.from("profiles").select("id,username").in("id", sellerIds) : { data: [] };
  const nameOf = new Map(((names ?? []) as { id: string; username: string | null }[]).map((p) => [p.id, p.username]));
  return {
    installed: true, isOwner: role === "owner", enabled: s.enabled === true, disputeHours: n(s.dispute_hours), effectiveFrom: String(s.effective_from), environment: s.environment,
    totals: postageTotals(all), complete: rows.length < LIMIT,
    review: waiting.map((r) => ({ ...toCharge(r, kept, s.environment), sellerId: String(r.seller_id), sellerName: nameOf.get(String(r.seller_id)) ?? null, disputeNote: r.dispute_note ?? null })),
  };
}

const DECIDE_MESSAGES = ["Only the Owner or an Admin can decide a postage charge.", "You cannot decide your own postage charge.", "This postage charge was already cancelled.", "The reviewed amount must be between zero and the amount charged.", "Postage charge not found.", "A reason of 3 to 500 characters is required."];
export async function decidePostage(userDb: Db, admin: Db, userId: string, chargeId: string, amountCents: number, note: string): Promise<{ ok: true; returnedCents: number } | { ok: false; error: string }> {
  if (!(await staffRole(userDb, userId))) return { ok: false, error: "Only the Owner or an Admin can decide a postage charge." };
  const { data, error } = await admin.rpc("decide_seller_postage", { _actor: userId, _charge: chargeId, _amount_cents: amountCents, _note: note });
  if (error) { const text = String(error.message ?? ""); return { ok: false, error: DECIDE_MESSAGES.find((k) => text.includes(k)) ?? "The decision could not be saved. Nothing was changed." }; }
  return { ok: true, returnedCents: n((data as { returned_cents?: unknown } | null)?.returned_cents) };
}
export async function setPostageSettings(userDb: Db, admin: Db, userId: string, enabled: boolean, disputeHours: number, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await staffRole(userDb, userId)) !== "owner") return { ok: false, error: "Only the Owner can change postage collection." };
  const { error } = await admin.rpc("set_seller_postage_settings", { _actor: userId, _enabled: enabled, _dispute_hours: disputeHours, _reason: reason });
  return error ? { ok: false, error: "The change could not be saved. Nothing was changed." } : { ok: true };
}
