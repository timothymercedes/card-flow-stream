// Server-only: which postage provider serves an order, EasyPost quotes and purchases for orders, prepaid letter
// postage for envelopes, and the Owner's provider overview. Shippo's own calls stay in shippo.functions.ts.
import { notPreviewOrUnknown } from "./paymentClients.server";
import { carrierKey } from "./teamTestEnvironment";
import { stateCode } from "./tax/taxAddress";
import { quotedFromSelectedAddress } from "./shippoRateBinding";
import { resolveReturnAddress, recordShipmentAddresses } from "./returnAddresses.server";
import type { ReturnAddress } from "./returnAddresses";
import { rateBoundToOrder } from "./shippoRateBinding";
import { labelChoiceAllowed, buyerServiceRate, liveBuyerService } from "./shippingMargin";
import { classifyShipItem, methodSaysStiff, resolveEnvelopeStiff } from "./shippingRules";
import { bundleKey, bundleable } from "./smartBundles";
import { isBulkLot } from "./bulkLots";
import { labelPurchaseProblem } from "./labelEligibility";
import { sellerLabelAccessProblem, labelReprintEligible } from "./shippingStages";
import { appendShippingLine } from "./shippingLedger.server";
import { postageLine, postageRefundLine, SHIPPING_LEDGER_SINCE, type LedgerEnvironment } from "./shippingLedger";
import { orderQuoteReference, quoteReferenceFor, ADDRESS_MOVED_ENVELOPE } from "./addressRevision";
import { readAddressRevisions } from "./addressRevision.server";
import { createShipment, getShipment, buyShipment, refundShipment, easyPost, easyPostKey, shipmentCostCents, refundStatus, type EasyPostAddress, type EasyPostShipment } from "./easypost.server";
import { DEFAULT_PROVIDER_SETTINGS, PROVIDERS, PROVIDER_NAME, easyPostCarrierName, easyPostRateId, easyPostServiceName, letterDecision, usableByMode, tradeReference, normalizeProviderSettings, providerOfTransaction, providerPlan, purchaseOutcome, type ProviderKey, type ProviderSettings, type ShipmentKind } from "./shippingProviders";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const notInstalled = (e: { code?: string } | null) => e?.code === "PGRST205" || e?.code === "42P01";
const DECLINE_WINDOW_MS = 24 * 3_600_000;
export const NO_PROVIDER_MESSAGE = "Postage can't be bought right now. Nothing was charged. Please try again shortly.";
export const SRC = { declined: "easypost_label_declined", bought: "easypost_label_purchase", envelopeAttempt: "easypost_envelope_attempt", envelope: "easypost_envelope_postage", envelopeRefund: "easypost_envelope_refund", letterScan: "easypost_letter_scan" } as const;

// The alerts table accepts info, warning and critical only; anything else is refused and the alert would be lost.
async function alertOwner(db: Db, kind: string, orderId: string | null, details: Record<string, unknown>, opts: { severity?: "info" | "warning" | "critical"; amountCents?: number } = {}) {
  try {
    const { error } = await db.from("financial_integrity_alerts").insert({ severity: opts.severity ?? "critical", kind, order_id: orderId, details, ...(opts.amountCents != null ? { amount_cents: opts.amountCents } : {}) });
    if (error) console.error("shipping provider alert not saved", kind, error.message);
  } catch (e) { console.error("shipping provider alert failed", kind, e instanceof Error ? e.message : e); }
}

/** The Owner's switches. Before the settings are stored both providers are on; a read that fails for any other reason stops the work. */
export async function readProviderSettings(db: Db): Promise<{ settings: ProviderSettings; installed: boolean }> {
  const { data, error } = await db.from("shipping_provider_settings").select("provider,enabled");
  if (error) {
    if (notInstalled(error)) return { settings: { ...DEFAULT_PROVIDER_SETTINGS }, installed: false };
    throw new Error("Shipping provider settings could not be read. Nothing was bought.");
  }
  return { settings: normalizeProviderSettings(data), installed: true };
}
/** A provider with a test key is left out while the other provider holds a live key, so a real order never gets test postage. */
export const usableProviders = (env: Record<string, string | undefined> = process.env): Record<ProviderKey, boolean> => {
  const shippo = carrierKey(env, env === process.env ? notPreviewOrUnknown() : null);
  return usableByMode({ easypost: easyPostKey(env)?.mode ?? null, shippo: !shippo ? null : shippo.startsWith("shippo_test_") ? "test" : "production" });
};

/**
 * The providers that may serve this order now. EasyPost is skipped after it clearly refused this order in the last
 * day, but only once each refused shipment is read back without postage: a backup label is never bought while the
 * first provider might still have sold one.
 */
export async function orderLabelPlan(db: Db, orderId: string, kind: ShipmentKind = "package"): Promise<ProviderKey[]> {
  const { settings } = await readProviderSettings(db);
  const declined: ProviderKey[] = [];
  const since = new Date(Date.now() - DECLINE_WINDOW_MS).toISOString();
  const { data, error } = await db.from("shipment_events").select("raw").eq("order_id", orderId).eq("source", SRC.declined).gte("created_at", since).limit(20);
  if (error) throw new Error("This order's shipping history could not be read. Nothing was bought.");
  for (const row of (data ?? []) as { raw: { shipment_id?: string } | null }[]) {
    const id = row.raw?.shipment_id;
    if (id) {
      const s = await getShipment(id);
      if (!s.ok || !s.body) throw new Error("An earlier label attempt for this order could not be checked. Do not retry until it is checked.");
      if (s.body.postage_label?.label_url) {
        await alertOwner(db, "shipping_provider_failover_blocked", orderId, { provider: "easypost", shipment_id: id, reason: "postage exists after a refusal" });
        throw new Error("A label may already exist for this order. Do not buy another until support has checked it.");
      }
    }
    if (!declined.includes("easypost")) declined.push("easypost");
  }
  return providerPlan(kind, settings, usableProviders(), declined);
}

export type QuotedRate = { objectId: string; provider: string; service: string; amount: string; currency: string; days: number | null };
const toRates = (s: EasyPostShipment): QuotedRate[] => (s.rates ?? [])
  .filter((r) => Number(r.rate) > 0)
  .map((r) => ({ objectId: easyPostRateId(s.id, r.id), provider: easyPostCarrierName(r.carrier), service: easyPostServiceName(r.carrier, r.service), amount: r.rate, currency: "USD", days: r.delivery_days ?? null }));

type DeliveryCheck = { to_address?: { verifications?: { delivery?: { success?: boolean; errors?: { message?: string }[] } } } | null };
/** The carrier's own reason when it refuses the buyer's address, so the seller knows what the buyer must correct; null when it did not refuse. */
export function addressRefusal(body: DeliveryCheck): string | null {
  const check = body.to_address?.verifications?.delivery;
  if (!check || check.success !== false) return null;
  const why = [...new Set((check.errors ?? []).map((e) => (e.message ?? "").trim()).filter(Boolean))].join("; ").slice(0, 300);
  return `The buyer's address couldn't be verified${why ? `: ${why}` : ""}. Message the buyer to confirm it.`;
}
export type OrderQuote =
  | { kind: "rates"; shipmentId: string; rates: QuotedRate[]; addressVerified: boolean }
  | { kind: "address"; message: string }
  | { kind: "unavailable"; reason: string };
/** Real EasyPost rates for one order's package. "unavailable" lets the caller ask the backup; nothing is bought here. */
export async function quoteEasyPostOrder(input: { orderId: string; addressRevision?: number | null; from: EasyPostAddress; to: EasyPostAddress; parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number }; signature: boolean }): Promise<OrderQuote> {
  const r = await createShipment({ from: input.from, to: input.to, parcel: input.parcel, reference: orderQuoteReference(input.orderId, input.addressRevision), signature: input.signature, verifyDelivery: true });
  if (!r.ok || !r.body) { console.error("[easypost] quote failed", { orderId: input.orderId, status: r.status, error: r.error }); return { kind: "unavailable", reason: r.error ?? "no answer" }; }
  const check = r.body.to_address?.verifications?.delivery;
  const refused = addressRefusal(r.body);
  if (refused) return { kind: "address", message: refused };
  const rates = toRates(r.body);
  if (!rates.length) return { kind: "unavailable", reason: "no rates" };
  return { kind: "rates", shipmentId: r.body.id, rates, addressVerified: check?.success === true };
}

type LabelOrder = { id: string; ship_zip?: string | null; ship_country?: string | null; is_giveaway?: boolean | null; delivery_choice?: unknown };
/**
 * Before paying: the EasyPost rate must belong to a shipment quoted for this very order (seller's origin, buyer's
 * address), still unbought, and be the label PullBid Live allows (the cheapest, or the service the buyer paid for).
 */
export async function bindEasyPostRate(db: Db, order: LabelOrder, seller: { address_zip?: string | null; address_country?: string | null; street1?: string | null } | null, ep: { shipmentId: string; rateId: string }) {
  const refresh = new Error("This shipping rate doesn't match this order. Refresh rates and try again.");
  const { settings } = await readProviderSettings(db);
  if (!settings.easypost || !easyPostKey(process.env)) throw new Error("That delivery option is no longer available. Refresh the options and pick again.");
  const s = await getShipment(ep.shipmentId);
  if (!s.ok || !s.body) throw refresh;
  const sh = s.body;
  // The quote names its order and, once the database counts address changes, the address it was priced for.
  const quotedFor = quoteReferenceFor(sh.reference, order.id);
  if (!quotedFor.ok) throw refresh;
  const bound = rateBoundToOrder({ rateShipmentId: ep.shipmentId, shipment: { object_id: sh.id, address_from: sh.from_address ?? null, address_to: sh.to_address ?? null }, order, seller });
  if (!bound.ok) throw refresh;
  // Same ZIP is not enough: the quote must come from the return address selected for this label.
  if (seller?.street1 != null && !quotedFromSelectedAddress((sh.from_address as { street1?: string | null } | null)?.street1, seller.street1)) throw refresh;
  if (sh.postage_label?.label_url) throw new Error("A label already exists or another purchase is in progress. Do not buy another label.");
  const rates = toRates(sh);
  const chosen = rates.find((r) => r.objectId === easyPostRateId(ep.shipmentId, ep.rateId));
  if (!chosen) throw refresh;
  if (!order.is_giveaway) {
    const cents = (v: string) => Math.round(Number(v) * 100);
    const buyerService = liveBuyerService(order.delivery_choice);
    if (buyerService) {
      const offered = buyerServiceRate(rates, buyerService);
      if (!offered || offered.objectId !== chosen.objectId) throw new Error(`The buyer paid for ${buyerService.carrier} ${buyerService.service}. Refresh the options and print that label.`);
    } else if (!labelChoiceAllowed(cents(chosen.amount), Math.min(...rates.map((r) => cents(r.amount))))) {
      throw new Error("That delivery option isn't available for this order. Refresh the options and pick again.");
    }
  }
  return { quotedRevision: quotedFor.revision, quotedAt: (sh as { created_at?: string | null }).created_at ?? null, signature: sh.options?.["delivery_confirmation"] === "SIGNATURE", quotedRate: { object_id: chosen.objectId, amount: chosen.amount, provider: chosen.provider, servicelevel: { name: chosen.service } } };
}

export type ProviderTx = { status: "SUCCESS" | "ERROR"; messages?: { text: string }[]; object_id?: string; tracking_number?: string | null; tracking_url_provider?: string | null; label_url?: string | null; rate?: { object_id: string; amount: string; provider: string; servicelevel: { name: string } } };
const bought = (s: EasyPostShipment | null) => !!s?.postage_label?.label_url;
/**
 * Buys the bound shipment once. EasyPost refuses a second purchase of the same shipment, and an answer that never
 * arrived is settled by reading the shipment back: postage found counts as bought, a clear refusal as declined,
 * anything else as unknown (the caller keeps the order locked). Returns null for unknown.
 */
async function buyOnce(ep: { shipmentId: string; rateId: string }, insureUsd: number) {
  const r = await buyShipment(ep.shipmentId, ep.rateId, insureUsd > 0 ? insureUsd.toFixed(2) : undefined);
  let sh = r.ok ? r.body : null;
  let status = r.status;
  if (!bought(sh)) {
    // Never trust a missing or failed answer alone: read the shipment back.
    const back = await getShipment(ep.shipmentId);
    if (back.ok && bought(back.body)) sh = back.body;
    else if (!back.ok) status = null;
  }
  return { outcome: purchaseOutcome({ httpStatus: status, hasPostage: bought(sh) }), sh, error: r.error };
}
export async function purchaseEasyPost(db: Db, orderId: string, ep: { shipmentId: string; rateId: string }, insureUsd: number, quoted: { provider: string; servicelevel: { name: string } }): Promise<ProviderTx | null> {
  const { outcome, sh, error: buyError } = await buyOnce(ep, insureUsd);
  const r = { error: buyError };
  if (outcome === "unknown") {
    await alertOwner(db, "shipping_provider_outcome_unknown", orderId, { provider: "easypost", shipment_id: ep.shipmentId });
    return null;
  }
  if (outcome === "declined") {
    // Recorded so the next quote for this order goes to the backup. No price and no address in this history.
    await db.from("shipment_events").insert({ order_id: orderId, source: SRC.declined, message: "The first postage provider could not issue this label. No postage was bought.", raw: { provider: "easypost", shipment_id: ep.shipmentId } });
    await alertOwner(db, "shipping_provider_failed", orderId, { provider: "easypost", shipment_id: ep.shipmentId, error: r.error });
    return { status: "ERROR", messages: [{ text: `EasyPost could not issue this label: ${r.error ?? "no reason was given"}. Nothing was bought` }] };
  }
  const s = sh as EasyPostShipment;
  return {
    status: "SUCCESS", object_id: s.id, tracking_number: s.tracking_code ?? null, tracking_url_provider: s.tracker?.public_url ?? null, label_url: s.postage_label?.label_url ?? null,
    rate: { object_id: easyPostRateId(ep.shipmentId, ep.rateId), amount: (shipmentCostCents(s) / 100).toFixed(2), provider: quoted.provider, servicelevel: quoted.servicelevel },
  };
}
/** Asks EasyPost to refund an unused label. The money counts as returned only when EasyPost later confirms it. */
export async function refundEasyPost(shipmentId: string): Promise<{ status: "QUEUED" | "SUCCESS" | "ERROR"; refundId: string; reason?: string; reasonCode?: string }> {
  const r = await refundShipment(shipmentId);
  if (!r.ok || !r.body) return { status: "ERROR", refundId: shipmentId,
    reason: r.status === null ? "EasyPost did not answer, so the refund outcome is not confirmed. Check again before buying replacement postage."
      : `EasyPost refused the refund request (HTTP ${r.status}). No refund was confirmed.`,
    reasonCode: r.status === null ? "no_answer" : `http_${r.status}` };
  const status = refundStatus(r.body.refund_status);
  if (status === "ERROR") {
    const notApplicable = r.body.refund_status === "not_applicable";
    return { status, refundId: shipmentId, reasonCode: notApplicable ? "not_applicable" : "rejected",
      reason: notApplicable ? "EasyPost reports that a refund does not apply to this postage (not_applicable)."
        : "EasyPost reports that the postage refund was rejected (rejected)." };
  }
  return { status, refundId: shipmentId };
}
export const easyPostEnvironment = (): LedgerEnvironment | null => easyPostKey(process.env)?.mode ?? null;

// ---- Prepaid letter postage for envelopes ---------------------------------------------------------------------
export type EnvelopeInput = { orderId: string; weightOz: number; lengthIn: number; heightIn: number; thicknessIn: number; rigid: boolean;
  /** Other orders of the same buyer that travel in this same envelope (a Smart Bundle): one postage for all of them. */
  withOrderIds?: string[];
  /** The seller's saved return address for this envelope; their default when omitted. */
  returnAddressId?: string };
/** How many orders one request may name. Not a packing rule: the finished envelope's weight, thickness, size and stiffness decide what fits. */
export const ENVELOPE_BUNDLE_MAX = 20;
export type EnvelopeResult = { ok: true; labelUrl: string; test: boolean; nonmachinable: boolean } | { ok: false; error: string };
const ENVELOPE_ORDER = "buyer_id,quantity,created_at,shipping_due_at,label_url,label_purchased_at,label_purchase_started_at,company_retail,id,seller_id,listing_id,title,amount,shipping_amount,payment_status,status,is_giveaway,paid_at,delivery_choice,tracking_number,label_transaction_id,envelope_mailed_at,shipping_status,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country,shipping_settings_snapshot";

/** Who may print letter postage here: every seller once real postage is released; in test mode only the Owner's staff, because a test label is not valid postage. */
export async function envelopePostageAccess(db: Db, userId: string): Promise<{ available: boolean; test: boolean; reason: string | null }> {
  const k = easyPostKey(process.env);
  if (!k) return { available: false, test: false, reason: "not_configured" };
  const { settings } = await readProviderSettings(db);
  if (!settings.easypost) return { available: false, test: k.mode === "test", reason: "switched_off" };
  if (k.mode === "production") return { available: true, test: false, reason: null };
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  return (data ?? []).length ? { available: true, test: true, reason: null } : { available: false, test: true, reason: "test_mode" };
}
async function findEnvelope(db: Db, orderId: string): Promise<{ shipmentId: string; orderIds: string[] } | null> {
  const { data } = await db.from("shipment_events").select("source,raw,created_at").eq("order_id", orderId).in("source", [SRC.envelope, SRC.envelopeRefund, SRC.envelopeAttempt]).order("created_at", { ascending: false }).limit(1);
  const row = ((data ?? []) as { source: string; raw: { shipment_id?: string; orders?: string[]; status?: string } | null }[])[0];
  if (!row || !row.raw?.shipment_id || (row.source === SRC.envelopeRefund && row.raw.status === "SUCCESS")) return null;
  if (row.source === SRC.envelopeAttempt) {
    const carrier = await getShipment(row.raw.shipment_id);
    if (!carrier.ok) throw new Error("The existing postage attempt could not be checked. Do not buy replacement postage.");
    if (!carrier.body?.postage_label?.label_url || carrier.body.refund_status === "refunded") return null;
  }
  return { shipmentId: row.raw.shipment_id, orderIds: Array.isArray(row.raw.orders) && row.raw.orders.length ? row.raw.orders : [orderId] };
}
const findEnvelopeShipment = async (db: Db, orderId: string) => (await findEnvelope(db, orderId))?.shipmentId ?? null;

type EnvelopeOrder = Record<string, any>;
/** Why this one order may not travel by letter postage, or null. The same checks for a single order and for each order of a bundle. */
async function envelopeOrderProblem(db: Db, userId: string, order: EnvelopeOrder | null): Promise<string | null> {
  if (!order || order.seller_id !== userId) return "Order not found.";
  const problem = labelPurchaseProblem(order as never);
  if (problem) return problem;
  if (order.is_giveaway) return "Giveaway prizes ship with a label paid by the host.";
  if (order.envelope_mailed_at) return "This envelope was already recorded as mailed.";
  if (order.tracking_number || order.label_transaction_id) return "This order already has a tracked label.";
  if (await findEnvelopeShipment(db, order.id)) return "Postage was already printed for this order. Use Reprint postage.";
  if (liveBuyerService(order.delivery_choice)) return "The buyer paid for a faster tracked service. Print that label instead.";
  return null;
}
const itemCents = (o: EnvelopeOrder) => Math.max(0, Math.round(Number(o.amount ?? 0) * 100) - Math.round(Number(o.shipping_amount ?? 0) * 100));

/**
 * The seller's other open envelope orders for the same buyer and address: they may share this order's envelope and
 * its one postage. Never another seller's or another buyer's order, and never one that already has postage.
 */
export async function envelopeBundleMates(db: Db, userId: string, orderId: string): Promise<{ id: string; title: string | null; orderNumber: string | null }[]> {
  const { data: order } = await db.from("orders").select(ENVELOPE_ORDER).eq("id", orderId).maybeSingle();
  if (!order || order.seller_id !== userId || !bundleable(order)) return [];
  const { data } = await db.from("orders").select(`${ENVELOPE_ORDER},order_number`).eq("seller_id", userId).eq("buyer_id", order.buyer_id).eq("payment_status", "paid").eq("shipping_status", "pending_shipment").is("tracking_number", null).is("envelope_mailed_at", null).is("label_purchase_started_at", null).neq("id", orderId).order("created_at", { ascending: true }).limit(40);
  const out: { id: string; title: string | null; orderNumber: string | null }[] = [];
  for (const o of (data ?? []) as EnvelopeOrder[]) {
    if (out.length >= ENVELOPE_BUNDLE_MAX - 1) break;
    if (!bundleable(o as never) || bundleKey(o as never) !== bundleKey(order)) continue;
    if (await envelopeOrderProblem(db, userId, o)) continue;
    out.push({ id: o.id, title: o.title ?? null, orderNumber: o.order_number ?? null });
  }
  return out;
}

type EnvelopePrep = { ok: true; order: EnvelopeOrder; all: EnvelopeOrder[]; decision: { nonmachinable: boolean }; declaredStiff: boolean; ret: ReturnAddress } | { ok: false; error: string };
/** Every check made before letter postage is quoted or bought. Reads only; the quote and the purchase share it so they can never disagree. */
async function prepareEnvelope(db: Db, userId: string, input: EnvelopeInput): Promise<EnvelopePrep> {
  const access = await envelopePostageAccess(db, userId);
  if (!access.available) return { ok: false, error: access.reason === "test_mode" ? "Prepaid envelope postage is being tested and is not open to sellers yet. Use your own stamp for now." : "Prepaid envelope postage is not available right now. Nothing was bought." };
  const { data: order, error } = await db.from("orders").select(ENVELOPE_ORDER).eq("id", input.orderId).maybeSingle();
  if (error) return { ok: false, error: "Order not found." };
  const first = await envelopeOrderProblem(db, userId, order);
  if (first) return { ok: false, error: first };
  // A Smart Bundle: the buyer's other envelope orders ride in this envelope on the same postage.
  const mateIds = [...new Set(input.withOrderIds ?? [])].filter((id) => id !== order.id);
  if (mateIds.length > ENVELOPE_BUNDLE_MAX - 1) return { ok: false, error: "That is too many orders for one request. Print postage for fewer orders at a time." };
  const mates: EnvelopeOrder[] = [];
  if (mateIds.length) {
    const { data: rows, error: matesError } = await db.from("orders").select(ENVELOPE_ORDER).in("id", mateIds).eq("seller_id", userId);
    if (matesError || (rows ?? []).length !== mateIds.length) return { ok: false, error: "One of the orders for this envelope was not found. Nothing was bought." };
    for (const m of rows as EnvelopeOrder[]) {
      if (!bundleable(m as never) || !bundleable(order) || bundleKey(m as never) !== bundleKey(order)) return { ok: false, error: "Orders can share an envelope only when they go to the same buyer at the same address. Nothing was bought." };
      const p = await envelopeOrderProblem(db, userId, m);
      if (p) return { ok: false, error: `${p} Nothing was bought.` };
      mates.push(m);
    }
  }
  const all: EnvelopeOrder[] = [order, ...mates];
  const valueCents = all.reduce((a, o) => a + itemCents(o), 0);
  // The listing says whether this is a graded card or a bulk lot; an order without a listing is judged by its own title.
  const listingIds = [...new Set(all.map((o) => o.listing_id).filter(Boolean))];
  const { data: listingRows } = listingIds.length ? await db.from("listings").select("id,category,department,title,product_details").in("id", listingIds) : { data: [] };
  const listingOf = new Map<string, any>(((listingRows ?? []) as any[]).map((l) => [l.id, l]));
  const kindOf = (o: EnvelopeOrder) => { const listing = o.listing_id ? listingOf.get(o.listing_id) : null; return classifyShipItem({ category: listing?.category ?? o.category, department: listing?.department ?? null, title: listing?.title ?? o.title, gradingCompany: listing?.product_details?.grading_company ?? null, bulkLot: isBulkLot(listing?.product_details ?? null) }); };
  // A listing says so with its tick; a Live win says so with the package recorded on the order when it was won.
  const declaredStiff = all.some((o) => resolveEnvelopeStiff(o.listing_id ? listingOf.get(o.listing_id)?.product_details?.envelope_stiff : null) || methodSaysStiff((o as any).shipping_settings_snapshot?.shipping_method));
  const decision = letterDecision({
    weightOz: input.weightOz, lengthIn: input.lengthIn, heightIn: input.heightIn, thicknessIn: input.thicknessIn, rigid: input.rigid, valueCents,
    onlyRawCards: all.every((o) => kindOf(o) === "single_card"),
    domestic: String(order.ship_country || "US").toUpperCase() === "US",
  });
  if (!decision.eligible) return { ok: false, error: `${decision.problem} No postage was bought. Use tracked shipping for this order.` };

  // FROM / return address: the seller's own selected address. There is no company fallback.
  let ret: ReturnAddress;
  try { ret = await resolveReturnAddress(db, userId, input.returnAddressId); } catch (e) { return { ok: false, error: `${e instanceof Error ? e.message : "Add a return address before generating a label."} Nothing was bought.` }; }
  if (ret.country !== "US") return { ok: false, error: "Letter postage is only for mail sent from the United States." };
  return { ok: true, order, all, decision: { nonmachinable: decision.nonmachinable }, declaredStiff, ret };
}
const envelopeShipment = (order: EnvelopeOrder, ret: ReturnAddress, weightOz: number, nonmachinable: boolean, reference: string) => createShipment({
  from: { name: ret.name, street1: ret.street1, ...(ret.street2 ? { street2: ret.street2 } : {}), city: ret.city, state: ret.state, zip: ret.zip, country: "US", ...(ret.phone ? { phone: ret.phone } : {}) },
  to: { name: order.ship_name, street1: order.ship_address, city: order.ship_city, state: stateCode(order.ship_state) ?? order.ship_state, zip: order.ship_zip, country: "US" },
  parcel: { predefined: "Letter", weightOz }, reference, nonmachinable, verifyDelivery: true,
});
const letterRate = (s: EasyPostShipment) => (s.rates ?? []).find((r) => /^usps/i.test(r.carrier) && r.service === "First");

export type EnvelopeQuote = { ok: true; amountUsd: string; test: boolean; nonmachinable: boolean } | { ok: false; error: string };
/** The real USPS letter price for this envelope, from the same checks and addresses the purchase uses. Buys nothing and claims nothing. */
export async function quoteEnvelopePostage(db: Db, userId: string, input: EnvelopeInput): Promise<EnvelopeQuote> {
  const prep = await prepareEnvelope(db, userId, input);
  if (!prep.ok) return prep;
  const created = await envelopeShipment(prep.order, prep.ret, input.weightOz, prep.decision.nonmachinable, `envelope-quote:${prep.order.id}`);
  if (!created.ok || !created.body) return { ok: false, error: `EasyPost could not price this envelope: ${created.error ?? "no answer"}. Nothing was bought.` };
  { const refused = addressRefusal(created.body); if (refused) return { ok: false, error: `${refused} Nothing was bought.` }; }
  const letter = letterRate(created.body);
  if (!letter) return { ok: false, error: "USPS does not offer letter postage for this envelope. No postage was bought. Use tracked shipping for this order." };
  return { ok: true, amountUsd: Number(letter.rate).toFixed(2), test: (easyPostKey(process.env)?.mode ?? "test") === "test", nonmachinable: prep.decision.nonmachinable };
}

/**
 * Prints prepaid USPS letter postage for one envelope order. Refuses anything that is not a letter and never
 * chooses a package service instead. The order is not marked shipped: the seller still confirms mailing, and a
 * mail scan never counts as delivery.
 */
export async function buyEnvelopePostage(db: Db, userId: string, input: EnvelopeInput): Promise<EnvelopeResult> {
  // Read before the orders themselves: a correction saved at any moment after this makes the claim below fail.
  const revisions = await readAddressRevisions(db, [input.orderId, ...(input.withOrderIds ?? [])]);
  const prep = await prepareEnvelope(db, userId, input);
  if (!prep.ok) return prep;
  const { order, all, decision, declaredStiff, ret } = prep;

  // One claim per order, shared with tracked labels: while it is held nothing else can buy postage for this order.
  // In a bundle every order is claimed, in a fixed order, and all claims are given back if any one is refused.
  const ids = all.map((o) => o.id as string).sort();
  const claimed: string[] = [];
  const release = async () => { if (claimed.length) await db.from("orders").update({ label_purchase_started_at: null }).in("id", claimed).is("tracking_number", null); };
  for (const id of ids) {
    const revision = revisions?.get(id) ?? null;
    let claiming = db.from("orders").update({ label_purchase_started_at: new Date().toISOString() }).eq("id", id).eq("seller_id", userId)
      .eq("shipping_status", "pending_shipment").is("tracking_number", null).is("label_purchase_started_at", null).is("envelope_mailed_at", null);
    if (revision != null) claiming = claiming.eq("ship_address_revision", revision);
    const claim = await claiming.select("id").maybeSingle();
    if (claim.error) { await release(); return { ok: false, error: "The postage purchase could not be locked. Do not retry until the order is checked." }; }
    if (!claim.data) {
      await release();
      const now = revision == null ? null : (await readAddressRevisions(db, [id]))?.get(id) ?? null;
      if (revision != null && now != null && now !== revision) return { ok: false, error: ADDRESS_MOVED_ENVELOPE };
      return { ok: false, error: "Postage already exists or another purchase is in progress. Do not buy again." };
    }
    claimed.push(id);
  }
  // The claims now stop any further address correction. One saved between reading the orders and claiming them is
  // caught here, before anything is priced or bought, so the envelope never carries the earlier address.
  {
    const { data: fresh, error: freshError } = await db.from("orders").select("id,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country").in("id", ids);
    const byId = new Map(((fresh ?? []) as Record<string, unknown>[]).map((o) => [o["id"] as string, o]));
    const moved = freshError || all.some((o) => { const f = byId.get(o.id as string); return !f || ["ship_name", "ship_address", "ship_city", "ship_state", "ship_zip", "ship_country"].some((k) => (f[k] ?? null) !== ((o as Record<string, unknown>)[k] ?? null)); });
    if (moved) { await release(); return { ok: false, error: "The buyer updated the delivery address. Prepare this envelope again. Nothing was bought." }; }
  }

  const created = await envelopeShipment(order, ret, input.weightOz, decision.nonmachinable, `envelope:${order.id}`);
  // Nothing was bought yet, so the claim can be released on any failure up to here.
  if (!created.ok || !created.body) { await release(); return { ok: false, error: `EasyPost could not price this envelope: ${created.error ?? "no answer"}. Nothing was bought.` }; }
  { const refused = addressRefusal(created.body); if (refused) { await release(); return { ok: false, error: `${refused} Nothing was bought.` }; } }
  const letter = letterRate(created.body);
  // No letter rate means USPS will not carry this as a letter. Never a package service in its place.
  if (!letter) { await release(); return { ok: false, error: "USPS does not offer letter postage for this envelope. No postage was bought. Use tracked shipping for this order." }; }

  // Durable trusted provider identity BEFORE purchase: an interrupted history save cannot hide purchased postage.
  const attempt = await db.from("shipment_events").insert(ids.map(id => ({ order_id: id, source: SRC.envelopeAttempt,
    message: "EasyPost envelope prepared; purchase outcome must be checked before any replacement.",
    raw: { provider: "easypost", shipment_id: created.body!.id, orders: ids } })));
  if (attempt.error) { await release(); return { ok: false, error: "The postage attempt could not be saved. Nothing was bought." }; }

  const tx = await purchaseEasyPost(db, order.id, { shipmentId: created.body.id, rateId: letter.id }, 0, { provider: "USPS", servicelevel: { name: "First-Class Mail letter" } });
  if (!tx) return { ok: false, error: "USPS postage was not confirmed. Do not retry until this order is checked for printed postage." };
  if (tx.status !== "SUCCESS" || !tx.label_url) { await release(); return { ok: false, error: `${(tx.messages ?? []).map((m) => m.text).join("; ") || "EasyPost did not return a label"}. Nothing was charged.` }; }

  // Both addresses exactly as printed are kept with each order in the envelope; later profile changes never reach them.
  let addressesSaved = true;
  for (const id of ids) if (!await recordShipmentAddresses(db, { orderId: id, senderId: userId, returnAddress: ret, kind: "envelope", provider: "easypost", shipmentId: created.body.id, from: created.body.from_address ?? ret, to: created.body.to_address })) addressesSaved = false;
  if (!addressesSaved) await alertOwner(db, "envelope_address_not_recorded", order.id, { shipment_id: created.body.id, orders: ids });
  const mode = easyPostEnvironment() ?? "test";
  // The order stays "to ship" and untracked: no tracking number, no shipped status, no payout timer.
  const ev = await db.from("shipment_events").insert(ids.map((id) => ({ order_id: id, source: SRC.envelope, message: ids.length > 1 ? `Prepaid letter postage printed for ${ids.length} orders in one envelope. No order is shipped until the seller confirms it was mailed.` : "Prepaid letter postage printed. The order is not shipped until the seller confirms it was mailed.", raw: { provider: "easypost", kind: "letter", shipment_id: created.body!.id, nonmachinable: decision.nonmachinable, test: mode === "test", ...(ids.length > 1 ? { orders: ids } : {}) } })));
  if (ev.error) await alertOwner(db, "envelope_postage_not_recorded", order.id, { provider: "easypost", shipment_id: created.body.id, orders: ids });
  const postageCents = Math.round(Number(tx.rate?.amount ?? 0) * 100);
  const buyerShippingCents = all.reduce((a, o) => a + Math.max(0, Math.round(Number(o.shipping_amount ?? 0) * 100)), 0);
  // One postage, one ledger line: on the order that carries the bundle's shipping payment.
  const payer = [...all].sort((a, b) => Number(b.shipping_amount ?? 0) - Number(a.shipping_amount ?? 0))[0] ?? order;
  await appendShippingLine(db, postageLine(payer as never, mode, created.body.id, postageCents));
  // A zero shipping line is never read as free shipping (one order of a combined package pays for all of them): only
  // the seller's own choice recorded at checkout counts.
  // Postage above what the buyer paid: the seller's part is recorded against the seller's own earnings (free shipping,
  // the seller's own discount, a stiff envelope the listing did not state); any other part goes to the Owner for review.
  try {
    const { sellerFundedFacts, chargeSellerPostage } = await import("./sellerPostage.server");
    const { sellerPostageOwed } = await import("./sellerPostage");
    const facts = await sellerFundedFacts(db, ids);
    const owed = sellerPostageOwed({ postageCents, buyerShippingCents, sellerFundedCents: facts.sellerFundedCents, sellerFree: facts.sellerFree, nonmachinable: decision.nonmachinable, declaredStiff });
    if (owed) await chargeSellerPostage(db, { orderId: payer.id, environment: mode, transactionId: created.body.id, postageCents, buyerShippingCents, sellerFundedCents: facts.sellerFundedCents, owed });
  } catch (e) {
    console.error("envelope postage charge failed", payer.id, e instanceof Error ? e.message : e);
    await alertOwner(db, "seller_postage_not_recorded", payer.id, { provider: "easypost", shipment_id: created.body.id, orders: ids }, { severity: "warning" });
  }
  return { ok: true, labelUrl: tx.label_url, test: mode === "test", nonmachinable: decision.nonmachinable };
}

/** The seller's reprint of postage already bought for an envelope order. Buys nothing. */
export async function reprintEnvelopePostage(db: Db, userId: string, orderId: string): Promise<EnvelopeResult | { ok: true; labelUrl: null }> {
  const { data: order, error } = await db.from("orders").select(LABEL_ACCESS_COLUMNS).eq("id", orderId).maybeSingle();
  if (error) return { ok: false, error: "The order could not be read. Please try again." };
  if (!order || order.seller_id !== userId) return { ok: false, error: "Order not found." };
  const restricted = sellerLabelAccessProblem(order);
  if (restricted) return { ok: false, error: restricted };
  const shipmentId = await findEnvelopeShipment(db, orderId);
  if (!shipmentId) return { ok: true, labelUrl: null };
  const s = await getShipment(shipmentId);
  const url = s.body?.postage_label?.label_url;
  if (!s.ok || !url) return { ok: false, error: "The postage could not be opened right now. Please try again." };
  return { ok: true, labelUrl: url, test: s.body?.mode === "test", nonmachinable: s.body?.options?.["machinable"] === false };
}

/**
 * Where the original label of the seller's own order is kept: the tracked label saved on the order, else the EasyPost
 * postage printed for its envelope. Only for the order's seller. Reads only; buys nothing.
 */
const LABEL_ACCESS_COLUMNS = "id,seller_id,label_url,order_number,payment_status,status,shipping_status,prep_status,shipment_verified_at,dropoff_scanned_at,envelope_mailed_at,first_scan_at,shipped_at,carrier_delivered_at";
/** The open staff authorization for one reprint of a locked label, or null. A missing table reads as none. */
async function openLabelReprint(db: Db, orderId: string): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (db as any).from("order_label_reprints").select("id").eq("order_id", orderId).is("used_at", null).gt("expires_at", new Date().toISOString()).order("authorized_at", { ascending: false }).limit(1).maybeSingle();
  return r.error || !r.data ? null : String(r.data.id);
}

/** Closes a reprint authorization once its file was handed over, so it cannot be used again. */
export async function closeLabelReprint(db: Db, reprintId: string): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (db as any).from("order_label_reprints").update({ used_at: new Date().toISOString() }).eq("id", reprintId).is("used_at", null).gt("expires_at", new Date().toISOString()).select("id");
  return !r.error && r.data?.length === 1;
}

export async function sellerLabelSource(db: Db, userId: string, orderId: string): Promise<{ ok: true; url: string; orderNumber: string | null; reprintId?: string } | { ok: false; missing: boolean; forbidden?: boolean; error: string }> {
  const { data: order, error } = await db.from("orders").select(LABEL_ACCESS_COLUMNS).eq("id", orderId).maybeSingle();
  if (error) return { ok: false, missing: false, error: "The order could not be read right now. Nothing was bought. Please try again." };
  if (!order || order.seller_id !== userId) return { ok: false, missing: true, error: "Label not found." };
  const restricted = sellerLabelAccessProblem(order);
  // A locked label opens only under an unused, unexpired staff authorization, and never for a closed order.
  const reprintId = restricted && labelReprintEligible(order) ? await openLabelReprint(db, orderId) : null;
  if (restricted && !reprintId) return { ok: false, missing: false, forbidden: true, error: restricted };
  const reprint = reprintId ? { reprintId } : {};
  let stored = order.label_url;
  if (!stored && restricted) {
    // After the lock the file address is kept where only the server reads it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const kept = await (db as any).from("order_label_files").select("label_url").eq("order_id", orderId).maybeSingle();
    stored = kept.error || !kept.data ? null : String(kept.data.label_url);
  }
  if (stored) return { ok: true, url: stored, orderNumber: order.order_number ?? null, ...reprint };
  const shipmentId = await findEnvelopeShipment(db, orderId);
  if (!shipmentId) return { ok: false, missing: true, error: "This order has no label yet." };
  const s = await getShipment(shipmentId);
  const url = s.body?.postage_label?.label_url;
  if (!s.ok || !url) return { ok: false, missing: false, error: `EasyPost could not return this label: ${s.error ?? "no label on the shipment"}. Nothing was bought. Please try again.` };
  return { ok: true, url, orderNumber: order.order_number ?? null, ...reprint };
}

/** Shipping-history mark written when the seller's label file is handed to them through this site. */
export const LABEL_OPENED_SOURCE = "label_file_opened";
/** Records, once per order, that the label file was handed to its seller. Never fails the hand-over. */
export async function recordLabelOpened(db: Db, orderId: string): Promise<void> {
  try {
    const seen = await db.from("shipment_events").select("id").eq("order_id", orderId).eq("source", LABEL_OPENED_SOURCE).limit(1);
    if (seen.error || seen.data?.length) return;
    await db.from("shipment_events").insert({ order_id: orderId, source: LABEL_OPENED_SOURCE, message: "The seller opened or saved the label file. This shows the file was handed over; it does not prove it was printed or attached.", raw: { kind: "label_file" } });
  } catch { /* evidence only */ }
}
/** Which of the caller's own orders have that mark. Reads only. */
export async function labelFilesOpened(db: Db, userId: string, orderIds: string[]): Promise<string[]> {
  if (orderIds.length === 0) return [];
  const { data: own } = await db.from("orders").select("id").eq("seller_id", userId).in("id", orderIds);
  const mine = ((own ?? []) as { id: string }[]).map((o) => o.id);
  if (mine.length === 0) return [];
  const { data } = await db.from("shipment_events").select("order_id").in("order_id", mine).eq("source", LABEL_OPENED_SOURCE).limit(1000);
  return [...new Set(((data ?? []) as { order_id: string }[]).map((r) => r.order_id))];
}

/** Which of the seller's own orders have envelope postage printed and not cancelled. Reads only. */
export async function envelopePostagePrinted(db: Db, userId: string, orderIds: string[]): Promise<string[]> {
  if (orderIds.length === 0) return [];
  const { data: own } = await db.from("orders").select("id").eq("seller_id", userId).in("id", orderIds);
  const mine = ((own ?? []) as { id: string }[]).map((o) => o.id);
  if (mine.length === 0) return [];
  const { data } = await db.from("shipment_events").select("order_id,source,created_at,raw").in("order_id", mine).in("source", [SRC.envelope, SRC.envelopeRefund, SRC.envelopeAttempt]).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1000);
  const last = new Map<string, string>();
  for (const row of (data ?? []) as { order_id: string; source: string; raw?: { status?: string } }[]) if (row.source !== SRC.envelopeRefund || row.raw?.status === "SUCCESS") last.set(row.order_id, row.source);
  const recovered = await Promise.all(mine.filter(id => last.get(id) === SRC.envelopeAttempt).map(async id => ({ id, found: await findEnvelope(db, id).catch(() => null) })));
  for (const r of recovered) if (r.found) last.set(r.id, SRC.envelope);
  return mine.filter((id) => last.get(id) === SRC.envelope);
}

/** Unused letter postage: asks for the refund and frees the order for other postage only when EasyPost accepts the request. */
export async function refundEnvelopePostage(db: Db, userId: string, orderId: string): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const { data: order } = await db.from("orders").select("id,seller_id,envelope_mailed_at,paid_at,shipping_amount,payment_status,prep_status,dropoff_scanned_at,status,shipped_at,first_scan_at,carrier_delivered_at").eq("id", orderId).maybeSingle();
  if (!order || order.seller_id !== userId) return { ok: false, error: "Order not found." };
  // A verified package's postage is locked: voiding it is label access too.
  if (!order.envelope_mailed_at && sellerLabelAccessProblem(order as never)) return { ok: false, error: "This package was already verified, so its postage is locked and can't be refunded here." };
  if (order.envelope_mailed_at) return { ok: false, error: "This envelope was recorded as mailed, so its postage can't be refunded." };
  const found = await findEnvelope(db, orderId);
  if (!found) return { ok: false, error: "No printed postage was found for this order." };
  const shipmentId = found.shipmentId;
  // One postage may cover a bundle: it can be refunded only while none of its orders was mailed.
  const { data: covered, error: coveredError } = await db.from("orders").select("id,envelope_mailed_at").in("id", found.orderIds).eq("seller_id", userId);
  if (coveredError) return { ok: false, error: "The orders in this envelope could not be read. Nothing was refunded." };
  const coveredIds = ((covered ?? []) as { id: string; envelope_mailed_at: string | null }[]);
  if (coveredIds.some((o) => o.envelope_mailed_at)) return { ok: false, error: "An order in this envelope was recorded as mailed, so its postage can't be refunded." };
  const r = await refundEasyPost(shipmentId);
  if (r.status === "ERROR") {
    const reason = r.reason ?? "EasyPost did not confirm a refund.";
    const saved = await db.from("shipment_events").insert(coveredIds.map((o) => ({ order_id: o.id,
      source: "easypost_envelope_refund_failed", message: reason,
      raw: { provider: "easypost", shipment_id: shipmentId, status: "ERROR", reason_code: r.reasonCode ?? "unknown" } })));
    return { ok: false, error: `${reason} The existing postage record was kept; no replacement was bought.${saved.error ? " The failed attempt could not be saved to history." : ""}` };
  }
  const allIds = coveredIds.map((o) => o.id);
  await db.from("shipment_events").insert(allIds.map((id) => ({ order_id: id, source: SRC.envelopeRefund, message: `Unused letter postage refund ${r.status === "SUCCESS" ? "confirmed" : "requested"}`, raw: { provider: "easypost", shipment_id: shipmentId, status: r.status } })));
  if (r.status === "SUCCESS") {
    await (await import("./postageRefundCompletion.server")).releaseConfirmedEnvelopeRefund(db, shipmentId);
    await recordEasyPostRefundConfirmed(db, shipmentId);
  }
  return { ok: true, status: r.status };
}

/** Once EasyPost confirms a refund, the postage returns to the shipping ledger: one line per shipment, however often this is called. */
export async function recordEasyPostRefundConfirmed(db: Db, shipmentId: string): Promise<"recorded" | "already" | "skipped" | "failed"> {
  const { data } = await db.from("shipping_ledger").select("order_id,environment,amount_cents").eq("kind", "postage_purchased").eq("reference", `label:${shipmentId}`).maybeSingle();
  if (!data) return "skipped";
  const { data: o } = await db.from("orders").select("id,seller_id,shipping_amount,paid_at,payment_status,delivery_choice").eq("id", data.order_id).maybeSingle();
  if (!o) return "skipped";
  // The seller no longer owes for postage the carrier refunded; anything already kept goes back to their earnings.
  await (await import("./sellerPostage.server")).sellerPostageRefunded(db, data.order_id, shipmentId);
  return appendShippingLine(db, postageRefundLine(o, data.environment as LedgerEnvironment, shipmentId, Number(data.amount_cents)));
}

// ---- Checkout estimates -------------------------------------------------------------------------------------------
/** The cheapest real EasyPost rate for a package between two areas, for showing a shipping price. Buys nothing; null lets the caller ask the backup. */
export async function estimateEasyPost(db: Db, input: { from: EasyPostAddress; to: EasyPostAddress; parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number } }): Promise<{ amountUsd: number; carrier: string; service: string } | null> {
  const { settings } = await readProviderSettings(db).catch(() => ({ settings: { ...DEFAULT_PROVIDER_SETTINGS } }));
  if (!settings.easypost || !usableProviders().easypost) return null;
  const r = await createShipment({ from: input.from, to: input.to, parcel: input.parcel, reference: "estimate" });
  if (!r.ok || !r.body) return null;
  const best = toRates(r.body).sort((a, b) => Number(a.amount) - Number(b.amount))[0];
  return best ? { amountUsd: Number(best.amount), carrier: best.provider, service: best.service } : null;
}

/** Every real EasyPost service for one package, for the buyer's faster-delivery choices. Buys nothing; null lets the caller ask the backup. */
export async function deliveryServicesEasyPost(db: Db, input: { from: EasyPostAddress; to: EasyPostAddress; parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number }; signature: boolean }): Promise<QuotedRate[] | null> {
  const { settings } = await readProviderSettings(db).catch(() => ({ settings: { ...DEFAULT_PROVIDER_SETTINGS } }));
  if (!settings.easypost || !usableProviders().easypost) return null;
  const r = await createShipment({ from: input.from, to: input.to, parcel: input.parcel, reference: "delivery-choice", signature: input.signature, timeoutMs: 6_000 });
  // A buyer is waiting at checkout: a slow or refused answer is logged and the backup provider is asked instead.
  if (!r.ok || !r.body) { console.error("[easypost] delivery choices: no usable answer", { status: r.status }); return null; }
  // Letter postage is untracked and is never a delivery choice.
  const rates = toRates({ ...r.body, rates: (r.body.rates ?? []).filter((x) => x.service !== "First") });
  return rates.length ? rates : null;
}

// ---- PB Trade labels ------------------------------------------------------------------------------------------
const TRADE_DECLINED = "trade_label_provider_declined";
/** Providers for one side of a trade. Always a tracked package; EasyPost is skipped after it clearly refused this side in the last day. */
export async function tradeLabelPlan(db: Db, tradeId: string, side: "from" | "to"): Promise<ProviderKey[]> {
  const { settings } = await readProviderSettings(db);
  const since = new Date(Date.now() - DECLINE_WINDOW_MS).toISOString();
  const { data, error } = await db.from("financial_integrity_alerts").select("id").eq("kind", TRADE_DECLINED).eq("details->>reference", tradeReference(tradeId, side)).gte("created_at", since).limit(1);
  if (error) throw new Error("This trade's label history could not be read. Nothing was bought.");
  return providerPlan("package", settings, usableProviders(), (data ?? []).length ? ["easypost"] : []);
}
export async function quoteEasyPostTrade(input: { tradeId: string; side: "from" | "to"; from: EasyPostAddress; to: EasyPostAddress; parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number } }): Promise<QuotedRate[] | null> {
  const r = await createShipment({ from: input.from, to: input.to, parcel: input.parcel, reference: tradeReference(input.tradeId, input.side) });
  if (!r.ok || !r.body) { console.error("[easypost] trade quote failed", { tradeId: input.tradeId, status: r.status }); return null; }
  const rates = toRates(r.body);
  return rates.length ? rates : null;
}
/** Before the sender's card is charged: the rate must belong to a shipment quoted for this side of this trade and still be unbought. */
export async function bindEasyPostTradeRate(tradeId: string, side: "from" | "to", ep: { shipmentId: string; rateId: string }): Promise<{ costCents: number; carrier: string; service: string; alreadyBought: boolean }> {
  const refresh = new Error("This rate doesn't match this trade. Get rates again.");
  const s = await getShipment(ep.shipmentId);
  if (!s.ok || !s.body || s.body.reference !== tradeReference(tradeId, side)) throw refresh;
  const chosen = toRates(s.body).find((r) => r.objectId === easyPostRateId(ep.shipmentId, ep.rateId));
  if (!chosen) throw refresh;
  // Already bought: only the very same option may be pressed again, which finishes recording it without a second charge.
  if (bought(s.body) && s.body.selected_rate?.id !== ep.rateId) throw new Error("A label already exists for this trade shipment. Do not buy another.");
  return { costCents: Math.round(Number(chosen.amount) * 100), carrier: chosen.provider, service: chosen.service, alreadyBought: bought(s.body) };
}
export type TradePurchase = { outcome: "bought"; labelUrl: string; tracking: string; shipmentId: string; test: boolean } | { outcome: "declined" | "unknown" };
/** Buys the trade label once. "unknown" means the label may exist: the caller must not refund the card or buy elsewhere. */
export async function purchaseEasyPostTrade(db: Db, tradeId: string, side: "from" | "to", ep: { shipmentId: string; rateId: string }): Promise<TradePurchase> {
  const { outcome, sh } = await buyOnce(ep, 0);
  const reference = tradeReference(tradeId, side);
  if (outcome === "bought" && sh?.postage_label?.label_url && sh.tracking_code) return { outcome: "bought", labelUrl: sh.postage_label.label_url, tracking: sh.tracking_code, shipmentId: sh.id, test: sh.mode === "test" };
  if (outcome === "declined") { await alertOwner(db, TRADE_DECLINED, null, { provider: "easypost", shipment_id: ep.shipmentId, reference }, { severity: "warning" }); return { outcome: "declined" }; }
  await alertOwner(db, "shipping_provider_outcome_unknown", null, { provider: "easypost", shipment_id: ep.shipmentId, reference });
  return { outcome: "unknown" };
}

// ---- Owner overview -------------------------------------------------------------------------------------------
export type ProviderOverview = {
  provider: ProviderKey; name: string; role: string; enabled: boolean; mode: "test" | "production" | "missing" | "unknown"; reachable: boolean;
  trackingSecretSet: boolean;
  /** Owner only. Null when the provider does not report it (or not in test mode). */
  walletCents: number | null; walletNote: string;
  /** Owner only: postage bought and refunded since the ledger began, real money and test apart. */
  spend: { production: { labels: number; boughtCents: number; refundedCents: number }; test: { labels: number; boughtCents: number; refundedCents: number } } | null;
};
export type ProvidersReport = {
  isOwner: boolean; settingsInstalled: boolean; providers: ProviderOverview[];
  failures: { id: string; kind: string; orderId: string | null; provider: string | null; at: string }[] | null;
  /** Labels and letter postage recorded on orders since the ledger began, against ledger lines. Null when unreadable. */
  reconciliation: { purchasesRecorded: number; ledgerLines: number; missing: number; since: string; complete: boolean } | null;
};
const FAILURE_KINDS = [TRADE_DECLINED, "envelope_postage_shortfall", "shipping_provider_failed", "shipping_provider_outcome_unknown", "shipping_provider_failover_blocked", "envelope_postage_not_recorded", "envelope_address_not_recorded", "label_cost_not_recorded", "label_refund_not_recorded", "shipping_ledger_not_recorded"];

export async function readProvidersReport(db: Db, userId: string): Promise<ProvidersReport | null> {
  const roles = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  const held = ((roles.data ?? []) as { role: string }[]).map((r) => r.role);
  if (roles.error || !held.length) return null;
  const isOwner = held.includes("owner");
  const { settings, installed } = await readProviderSettings(db).catch(() => ({ settings: { ...DEFAULT_PROVIDER_SETTINGS }, installed: false }));
  const env = process.env;
  const ep = easyPostKey(env);
  const shippoRaw = env["SHIPPO_API_KEY"] ?? "";
  const [epPing, wallet] = await Promise.all([
    ep ? easyPost("/shipments?page_size=1") : Promise.resolve(null),

    isOwner && ep?.mode === "production" ? easyPost<{ balance?: string }>("/users") : Promise.resolve(null),
  ]);
  const spendOf = async (provider: ProviderKey): Promise<ProviderOverview["spend"]> => {
    if (!isOwner) return null;
    const out = { production: { labels: 0, boughtCents: 0, refundedCents: 0 }, test: { labels: 0, boughtCents: 0, refundedCents: 0 } };
    const r = await db.from("shipping_ledger").select("environment,kind,amount_cents,reference").in("kind", ["postage_purchased", "postage_refunded"]).order("id", { ascending: false }).limit(5001);
    // A partial sum is never shown as the total.
    if (r.error || (r.data ?? []).length > 5000) return null;
    for (const l of (r.data ?? []) as { environment: "production" | "test"; kind: string; amount_cents: number; reference: string }[]) {
      if (providerOfTransaction(l.reference.replace(/^label(-refund)?:/, "")) !== provider) continue;
      const b = out[l.environment]; if (!b) continue;
      if (l.kind === "postage_purchased") { b.labels++; b.boughtCents += Number(l.amount_cents); } else b.refundedCents += Number(l.amount_cents);
    }
    return out;
  };
  const providers: ProviderOverview[] = [];
  for (const p of PROVIDERS) {
    const isEp = p === "easypost";
    const balance = isEp && wallet?.ok ? Math.round(Number(wallet.body?.balance ?? NaN) * 100) : NaN;
    providers.push({
      provider: p, name: PROVIDER_NAME[p], role: isEp ? "Exclusive provider — prepaid envelopes and tracked packages" : "Historical records only — no new postage", enabled: isEp && settings[p],
      mode: isEp ? (ep?.mode ?? "missing") : shippoRaw.startsWith("shippo_test_") ? "test" : shippoRaw.startsWith("shippo_live_") ? "production" : shippoRaw ? "unknown" : "missing",
      reachable: isEp ? !!epPing?.ok : false,
      trackingSecretSet: isEp ? !!env["EASYPOST_WEBHOOK_SECRET"] : !!(env["SHIPPO_WEBHOOK_SECRET"] || env["SHIPPO_WEBHOOK_TOKEN"]),
      walletCents: Number.isFinite(balance) ? balance : null,
      walletNote: !isOwner ? "Shown to the Owner only" : isEp ? (ep?.mode === "production" ? (Number.isFinite(balance) ? "EasyPost wallet" : "EasyPost did not report a balance") : "Test mode has no wallet; the balance appears once the real key is released") : "Shippo does not report a balance; postage is billed to the card on the Shippo account",
      spend: await spendOf(p),
    });
  }
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const f = await db.from("financial_integrity_alerts").select("id,kind,order_id,details,created_at").in("kind", FAILURE_KINDS).is("resolved_at", null).gte("created_at", since).order("created_at", { ascending: false }).limit(50);
  const failures = f.error ? null : ((f.data ?? []) as { id: string; kind: string; order_id: string | null; details: { provider?: string } | null; created_at: string }[]).map((a) => ({ id: a.id, kind: a.kind, orderId: a.order_id, provider: a.details?.provider ?? null, at: a.created_at }));
  const reconciliation = await reconcilePostage(db);
  return { isOwner, settingsInstalled: installed, providers, failures, reconciliation };
}

const RECON_LIMIT = 2000;
/**
 * Postage purchases the ledger is meant to hold, order by order: labels and letter postage bought for orders paid
 * since the ledger began. Giveaway labels are paid by the host and earlier orders are never backfilled, so neither
 * counts as a gap.
 */
async function reconcilePostage(db: Db): Promise<ProvidersReport["reconciliation"]> {
  const ev = await db.from("shipment_events").select("order_id,source,raw").in("source", ["shippo_label_purchase", SRC.bought, SRC.envelope]).gte("created_at", SHIPPING_LEDGER_SINCE).order("created_at", { ascending: false }).limit(RECON_LIMIT + 1);
  if (ev.error) return null;
  // One postage can cover a bundle of envelope orders: it is expected once, on the order that holds its ledger line.
  const rawEvents = ((ev.data ?? []) as { order_id: string; source: string; raw: { shipment_id?: string; orders?: string[]; status?: string } | null }[]).slice(0, RECON_LIMIT);
  const bundles = new Map<string, string[]>();
  for (const e of rawEvents) if (e.source === SRC.envelope && e.raw?.shipment_id && (e.raw.orders?.length ?? 0) > 1) bundles.set(e.raw.shipment_id, e.raw.orders!);
  const holder = new Map<string, string>();
  for (const [shipmentId, orderIds] of bundles) {
    const l = await db.from("shipping_ledger").select("order_id").eq("kind", "postage_purchased").eq("reference", `label:${shipmentId}`).in("order_id", orderIds).limit(1);
    if (l.error) return null;
    holder.set(shipmentId, ((l.data ?? []) as { order_id: string }[])[0]?.order_id ?? [...orderIds].sort()[0]!);
  }
  const events = rawEvents.filter((e) => { const h = e.raw?.shipment_id ? holder.get(e.raw.shipment_id) : undefined; return !h || e.order_id === h; });
  const ids = [...new Set(events.map((e) => e.order_id))];
  const expected = new Map<string, number>(), have = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const [o, l] = await Promise.all([
      db.from("orders").select("id,is_giveaway,paid_at").in("id", part),
      db.from("shipping_ledger").select("order_id").eq("kind", "postage_purchased").in("order_id", part).limit(5000),
    ]);
    if (o.error || l.error) return null;
    const covered = new Set(((o.data ?? []) as { id: string; is_giveaway: boolean | null; paid_at: string | null }[]).filter((r) => !r.is_giveaway && !!r.paid_at && Date.parse(r.paid_at) >= Date.parse(SHIPPING_LEDGER_SINCE)).map((r) => r.id));
    for (const e of events) if (part.includes(e.order_id) && covered.has(e.order_id)) expected.set(e.order_id, (expected.get(e.order_id) ?? 0) + 1);
    for (const r of (l.data ?? []) as { order_id: string }[]) have.set(r.order_id, (have.get(r.order_id) ?? 0) + 1);
  }
  let purchases = 0, lines = 0, missing = 0;
  for (const [id, n] of expected) { purchases += n; const got = have.get(id) ?? 0; lines += Math.min(got, n); missing += Math.max(n - got, 0); }
  return { purchasesRecorded: purchases, ledgerLines: lines, missing, since: SHIPPING_LEDGER_SINCE, complete: (ev.data ?? []).length <= RECON_LIMIT };
}

/** Owner only. Changes which provider new postage may use; orders, labels and history already made are untouched. */
export async function setProviderEnabled(userDb: Db, admin: Db, userId: string, provider: ProviderKey, enabled: boolean, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const roles = await userDb.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (roles.error || !(roles.data ?? []).length) return { ok: false, error: "Only the Owner can change shipping providers." };
  const { error } = await admin.rpc("set_shipping_provider_enabled", { _actor: userId, _provider: provider, _enabled: enabled, _reason: reason });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return { ok: false, error: "The provider switches could not be found in the database. Nothing was changed." };
    return { ok: false, error: "The change could not be saved. Nothing was changed." };
  }
  return { ok: true };
}
