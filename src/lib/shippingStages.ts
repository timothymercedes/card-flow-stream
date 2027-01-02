// The seller's six shipping stages, the same on every seller-managed order (Marketplace, Live, PB Store / PB Hub)
// and on each side of a PB Trade. Display only: nothing here buys postage or changes an order.

export const SHIPPING_STAGES = [
  { key: "received", label: "Order Received" },
  { key: "prepare", label: "Prepare Package" },
  { key: "label", label: "Generate Shipping Label" },
  { key: "print", label: "Print & Attach Label" },
  { key: "scan", label: "Scan Package" },
  { key: "dropoff", label: "Drop-Off & Carrier Acceptance" },
] as const;
export type ShippingStageKey = (typeof SHIPPING_STAGES)[number]["key"];
/** "unrecorded": a later step is recorded but this one has no record of its own. It is never ticked on a guess. */
/** "not_applicable": the seller shipped with a label of their own, so no label was generated or printed here. */
export type ShippingStage = { key: ShippingStageKey; label: string; state: "done" | "current" | "todo" | "unrecorded" | "not_applicable"; note?: string };

export type ShippingStageFacts = {
  payment_status?: string | null; status?: string | null; shipping_status?: string | null;
  label_url?: string | null; label_transaction_id?: string | null; tracking_number?: string | null; label_purchased_at?: string | null;
  dropoff_scanned_at?: string | null; first_scan_at?: string | null; shipped_at?: string | null; envelope_mailed_at?: string | null;
  prep_status?: string | null; carrier_delivered_at?: string | null;
  shipment_verified_at?: string | null; packed_at?: string | null; label_printed_at?: string | null;
  parcel_weight_oz?: number | string | null; parcel_dims?: unknown;
};

/**
 * The package was prepared on record: a label was bought through this site, and the weight and size the seller entered
 * for that label are saved on the order. A tracking number typed by hand, a scan or a delivery proves none of this.
 */
export function packageDetailsConfirmed(o: ShippingStageFacts): boolean {
  if (!(o.label_transaction_id || o.label_purchased_at)) return false;
  const d = (o.parcel_dims && typeof o.parcel_dims === "object" ? o.parcel_dims : null) as { lengthIn?: unknown; widthIn?: unknown; heightIn?: unknown } | null;
  return Number(o.parcel_weight_oz) > 0 && !!d && [d.lengthIn, d.widthIn, d.heightIn].every((v) => Number(v) > 0);
}

const ACCEPTED = new Set(["shipped", "in_transit", "delivered"]);

/** A label bought through this site, on record: its file, its purchase reference or its purchase time. A tracking number alone is not one. */
export function hasPurchasedLabel(o: ShippingStageFacts): boolean {
  return !!(o.label_url || o.label_transaction_id || o.label_purchased_at);
}

/** The seller shipped with a label of their own and typed its tracking number: no label or envelope postage was bought here. */
export function sellerOwnLabel(o: ShippingStageFacts, ui: { postagePrinted?: boolean } = {}): boolean {
  return !!o.tracking_number && !hasPurchasedLabel(o) && !ui.postagePrinted;
}

export const OWN_LABEL_NOTE = "Own label, not generated here";
export const OWN_LABEL_SHIPPED_NOTE = "You marked it shipped. Waiting for the carrier's first scan.";

export function hasShippingLabel(o: ShippingStageFacts): boolean {
  return !!(o.label_url || o.label_transaction_id || o.tracking_number || o.label_purchased_at);
}

/** Ordinary label access ends at verified preparation or fulfillment. A reprint needs separate staff authorization. */
export function sellerLabelAccessProblem(o: ShippingStageFacts): string | null {
  if (o.dropoff_scanned_at || o.prep_status === "ready_for_dropoff" || o.prep_status === "shipped" || o.prep_status === "delivered" || o.envelope_mailed_at || o.first_scan_at || o.shipped_at || o.carrier_delivered_at || ACCEPTED.has(String(o.status ?? "")) || ACCEPTED.has(String(o.shipping_status ?? "")) || o.status === "completed") return "This package is already verified or fulfilled. Ask support for an authorized label reprint.";
  if (["cancelled", "canceled", "refunded"].includes(String(o.status ?? "")) || o.payment_status === "refunded") return "This order is closed. Its label cannot be opened.";
  return null;
}

/** A staff-authorized reprint applies only to a verified or fulfilled package of a paid order, never to a closed order. */
export function labelReprintEligible(o: ShippingStageFacts): boolean {
  const closed = ["cancelled", "canceled", "refunded"].includes(String(o.status ?? "")) || o.payment_status !== "paid";
  return !closed && !!sellerLabelAccessProblem(o);
}

/** Order actions are independent of list filters and use the server's label restriction. */
export function sellerShippingActions(o: ShippingStageFacts, ui: { pickup?: boolean; postagePrinted?: boolean; labelUrl?: string | null } = {}) {
  const hasLabel = !ui.pickup && (hasShippingLabel(o) || !!ui.postagePrinted || !!ui.labelUrl);
  const restricted = !!sellerLabelAccessProblem(o);
  const labelReady = hasLabel && !restricted;
  const accepted = !!(o.envelope_mailed_at || o.shipped_at || o.first_scan_at || o.carrier_delivered_at || ACCEPTED.has(String(o.status ?? "")) || ACCEPTED.has(String(o.shipping_status ?? "")) || o.prep_status === "shipped" || o.prep_status === "delivered");
  const canPrepare = !ui.pickup && o.payment_status === "paid" && !accepted && !restricted;
  const scanned = !!o.dropoff_scanned_at || o.prep_status === "ready_for_dropoff";
  return { labelReady, canPrepare, canGenerate: canPrepare && !hasLabel, canScan: canPrepare && hasLabel && !scanned, canMail: !ui.pickup && o.payment_status === "paid" && !accepted && !!ui.postagePrinted && !hasShippingLabel(o), scanned };
}

/**
 * Empty for an order that is unpaid, cancelled or refunded: there is nothing to ship.
 * postagePrinted: envelope postage exists for the order. It is kept in the order's shipping history, not on the order,
 * so the caller passes it; without it an envelope with printed postage would still read "Generate Shipping Label".
 * labelOpened: the seller opened or saved the label file through this site (kept in the order's shipping history).
 * That record is the only thing that ticks "Print & Attach Label"; a scan or a delivery never ticks it for them.
 * "Prepare Package" is ticked by the packed mark, or by a label bought here for package details saved on the order.
 */
export function sellerShippingStages(o: ShippingStageFacts, ui: { preparing?: boolean; postagePrinted?: boolean; labelOpened?: boolean } = {}): ShippingStage[] {
  if (o.payment_status !== "paid" || o.status === "cancelled" || o.status === "canceled" || o.status === "refunded") return [];
  const prep = String(o.prep_status ?? "");
  const accepted = !!(o.first_scan_at || o.envelope_mailed_at);
  const scanned = !!o.dropoff_scanned_at;
  // Only a label bought here, or envelope postage printed here, ticks the label step. A typed tracking number never does.
  const label = hasPurchasedLabel(o) || !!ui.postagePrinted;
  const own = sellerOwnLabel(o, ui);
  const ownShipped = own && (!!o.shipped_at || o.status === "shipped");
  const done: Record<ShippingStageKey, boolean> = { received: true, prepare: !!o.packed_at || !!ui.preparing || packageDetailsConfirmed(o), label, print: label && (!!o.label_printed_at || !!ui.labelOpened), scan: scanned, dropoff: accepted };
  // The seller's own shipped mark proves no packing or scan here; it only moves the order on to waiting for the carrier.
  const lastDone = Math.max(SHIPPING_STAGES.reduce((at, s, i) => (done[s.key] ? i : at), 0), ownShipped && !accepted ? 4 : 0);
  let seenCurrent = false;
  return SHIPPING_STAGES.map((s, i) => {
    if (done[s.key]) return { ...s, state: "done" as const };
    if (own && (s.key === "label" || s.key === "print")) return { ...s, state: "not_applicable" as const, note: OWN_LABEL_NOTE };
    if (ownShipped && s.key === "dropoff" && !seenCurrent) { seenCurrent = true; return { ...s, state: "current" as const, note: OWN_LABEL_SHIPPED_NOTE }; }
    // A step passed over without its own record is shown as not recorded; the current step is the first one still ahead.
    if (i < lastDone || (ownShipped && !accepted && i <= 4)) return { ...s, state: "unrecorded" as const };
    if (!seenCurrent) { seenCurrent = true; return { ...s, state: "current" as const }; }
    return { ...s, state: "todo" as const };
  });
}

/** The buyer may correct the delivery address only until a label exists or its purchase has started. */
export function deliveryAddressLocked(o: ShippingStageFacts & { label_purchase_started_at?: string | null }): boolean {
  return hasShippingLabel(o) || !!o.label_purchase_started_at || !!o.envelope_mailed_at || !!o.shipped_at;
}
