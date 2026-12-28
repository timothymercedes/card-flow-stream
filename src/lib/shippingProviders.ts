/**
 * Shipping providers (Owner decision Dec 19 2026): EasyPost is the exclusive new-postage provider; Shippo identifies retained historical records. Pure and client-safe. One rule set decides which provider is asked, when the backup may be used,
 * whether an envelope may carry letter postage, and what a mail-piece scan means.
 */
import { CARD_TRACKED_VALUE_CENTS } from "./shippingRules";

export const PROVIDERS = ["easypost", "shippo"] as const;
export type ProviderKey = (typeof PROVIDERS)[number];
export const PROVIDER_NAME: Record<ProviderKey, string> = { easypost: "EasyPost", shippo: "Shippo" };
export type ProviderSettings = Record<ProviderKey, boolean>;
/** Only EasyPost may serve new postage, including before provider settings are installed. */
export const DEFAULT_PROVIDER_SETTINGS: ProviderSettings = { easypost: true, shippo: false };
export function normalizeProviderSettings(rows: readonly { provider?: unknown; enabled?: unknown }[] | null | undefined): ProviderSettings {
  const out = { ...DEFAULT_PROVIDER_SETTINGS };
  for (const r of rows ?? []) if ((PROVIDERS as readonly unknown[]).includes(r.provider) && typeof r.enabled === "boolean") out[r.provider as ProviderKey] = r.enabled;
  out.shippo = false;
  return out;
}

export type ShipmentKind = "letter" | "package";
/**
 * The provider that issues labels. Every seller and trade label is the original EasyPost label (Owner rule,
 * Dec 25 2026): there is no backup provider, so when EasyPost cannot quote or issue a label the seller sees
 * EasyPost's own answer and may try again. An earlier refusal therefore never removes EasyPost from the plan.
 */
export function providerPlan(_kind: ShipmentKind, s: ProviderSettings, usable: Record<ProviderKey, boolean>, _declined: readonly ProviderKey[] = []): ProviderKey[] {
  return (["easypost"] as ProviderKey[]).filter((p) => s[p] && usable[p]);
}

export type ProviderMode = "test" | "production" | null;
/**
 * Which providers have a key that may be used. A provider in test mode is never used while the other one is live:
 * a real order must not receive test postage just because the test provider is asked first.
 */
export function usableByMode(modes: Record<ProviderKey, ProviderMode>): Record<ProviderKey, boolean> {
  return { easypost: modes.easypost !== null, shippo: false };
}

/** PB Trade: receipt needs a carrier-recorded delivery, so a trade always ships tracked and never as a letter. */
export const TRADE_SHIPMENT_KIND: ShipmentKind = "package";
export const tradeReference = (tradeId: string, side: "from" | "to") => `trade:${tradeId}:${side}`;

/** A rate offered by EasyPost travels through the browser as "ep:<shipment>:<rate>"; anything else is Shippo's. */
export function parseEasyPostRate(rateId: string): { shipmentId: string; rateId: string } | null {
  const m = /^ep:(shp_[a-z0-9]+):(rate_[a-z0-9]+)$/i.exec(rateId);
  return m ? { shipmentId: m[1]!, rateId: m[2]! } : null;
}
/** New purchases fail before a provider request or charge when the supplied rate is not EasyPost's. */
export function requireEasyPostRate(rateId: string) {
  const rate = parseEasyPostRate(rateId);
  if (!rate) throw new Error("Refresh shipping rates. New labels must be issued by EasyPost.");
  return rate;
}
export const easyPostRateId = (shipmentId: string, rateId: string) => `ep:${shipmentId}:${rateId}`;
/** Which provider sold a label, read from the stored transaction. Historical Shippo labels keep answering "shippo". */
export function providerOfTransaction(transactionId: string | null | undefined): ProviderKey | null {
  if (!transactionId) return null;
  return /^shp_[a-z0-9]+$/i.test(transactionId) ? "easypost" : "shippo";
}

/**
 * What a provider's answer to a purchase means. Only a clear refusal lets the backup be used: after a timeout, a
 * dropped connection or a server error the postage may exist, so the order stays locked until it is checked.
 */
export type PurchaseOutcome = "bought" | "declined" | "unknown";
export function purchaseOutcome(r: { httpStatus: number | null; hasPostage: boolean }): PurchaseOutcome {
  if (r.hasPostage) return "bought";
  if (r.httpStatus != null && r.httpStatus >= 400 && r.httpStatus < 500 && r.httpStatus !== 408 && r.httpStatus !== 409 && r.httpStatus !== 429) return "declined";
  return "unknown";
}
export const failoverAllowed = (o: PurchaseOutcome) => o === "declined";

// ---- Letter postage -------------------------------------------------------------------------------------------
/** USPS letter limits (Domestic Mail Manual 101.1). An envelope outside them is not a letter. */
export const LETTER = { maxWeightOz: 3.5, minLengthIn: 5, maxLengthIn: 11.5, minHeightIn: 3.5, maxHeightIn: 6.125, minThicknessIn: 0.007, maxThicknessIn: 0.25 } as const;
export type EnvelopeFacts = {
  weightOz: number; lengthIn: number; heightIn: number; thicknessIn: number;
  /** True when the contents do not bend easily: a card in a hard top loader is rigid. */
  rigid: boolean;
  /** Merchandise value of everything in the envelope, in cents. */
  valueCents: number;
  /** True only when every item is a raw trading card. */
  onlyRawCards: boolean;
  domestic: boolean;
};
export type LetterDecision = { eligible: true; nonmachinable: boolean; problem: null } | { eligible: false; nonmachinable: false; problem: string };
/**
 * Whether this envelope may carry letter postage. A refusal is final for the envelope: nothing here ever picks a
 * package service instead, because that would raise the cost without the seller's or the buyer's agreement.
 */
export function letterDecision(e: EnvelopeFacts): LetterDecision {
  const no = (problem: string): LetterDecision => ({ eligible: false, nonmachinable: false, problem });
  const ok = (v: number) => Number.isFinite(v) && v > 0;
  if (!e.domestic) return no("Letter postage is only for addresses in the United States.");
  if (!e.onlyRawCards) return no("Letter envelopes are only for raw trading cards.");
  if (!(e.valueCents < CARD_TRACKED_VALUE_CENTS)) return no("Orders of $20 or more ship tracked.");
  if (!ok(e.weightOz) || !ok(e.lengthIn) || !ok(e.heightIn) || !ok(e.thicknessIn)) return no("Enter the envelope's weight, length, height and thickness.");
  if (e.weightOz > LETTER.maxWeightOz) return no("This is heavier than 3.5 oz, the most a letter may weigh.");
  if (e.thicknessIn > LETTER.maxThicknessIn) return no("This is thicker than 1/4 inch, the most a letter may be.");
  if (e.thicknessIn < LETTER.minThicknessIn) return no("This is thinner than a letter may be.");
  const long = Math.max(e.lengthIn, e.heightIn), short = Math.min(e.lengthIn, e.heightIn);
  if (long > LETTER.maxLengthIn || short > LETTER.maxHeightIn) return no("This envelope is larger than a letter (11.5 by 6.125 inches at most).");
  if (long < LETTER.minLengthIn || short < LETTER.minHeightIn) return no("This envelope is smaller than a letter (5 by 3.5 inches at least).");
  const ratio = long / short;
  // Rigid contents and unusual shapes cannot run through USPS sorting machines and carry a surcharge.
  return { eligible: true, nonmachinable: e.rigid || ratio < 1.3 || ratio > 2.5, problem: null };
}

/**
 * Who owes the difference when letter postage costs more than the buyer paid for shipping. The seller does when the
 * envelope turned out stiff without the listing saying so, or when the seller offered free shipping; anything else is
 * left for review. Nothing is deducted by this rule: it only names the party for the record.
 */
export function envelopeShortfall(input: { postageCents: number; buyerShippingCents: number; nonmachinable: boolean; declaredStiff: boolean; /** What the seller's own promotion or threshold took off the buyer's shipping. */ sellerFundedCents?: number }): { cents: number; owedBy: "seller" | "review"; reason: string } | null {
  const cents = Math.round(input.postageCents) - Math.max(0, Math.round(input.buyerShippingCents));
  if (!(cents > 0)) return null;
  // A discount the seller chose is the seller's: the part of the difference it explains is never PullBid Live's.
  if ((input.sellerFundedCents ?? 0) >= cents) return { cents, owedBy: "seller", reason: "The seller's own shipping discount lowered what the buyer paid, so the seller pays the difference." };
  if (input.buyerShippingCents <= 0) return { cents, owedBy: "seller", reason: "The seller offered free shipping and pays the postage." };
  if (input.nonmachinable && !input.declaredStiff) return { cents, owedBy: "seller", reason: "The envelope was stiff but the listing did not say so, so the buyer was charged ordinary letter postage." };
  return { cents, owedBy: "review", reason: "Postage cost more than the buyer's shipping payment." };
}

// ---- Tracking -------------------------------------------------------------------------------------------------
export type OrderShippingStep = "label_created" | "shipped" | "in_transit" | "delivered" | "returned" | "delivery_failed";
/** EasyPost tracker status for a tracked package, as this app's order step. Null changes nothing. */
export function easyPostPackageStep(status: string, hasFirstScan: boolean): OrderShippingStep | null {
  switch (status) {
    case "pre_transit": return "label_created";
    case "in_transit": case "out_for_delivery": case "available_for_pickup": return hasFirstScan ? "in_transit" : "shipped";
    case "delivered": return "delivered";
    case "return_to_sender": return "returned";
    case "failure": case "error": case "cancelled": return "delivery_failed";
    default: return null;
  }
}
/**
 * A scan of a letter's Intelligent Mail barcode is information only. It never marks an order shipped or delivered
 * and never starts a payout: the seller's mailing confirmation and the buyer's receipt (or 14 days) still decide.
 */
export const LETTER_SCAN_IS_DELIVERY_PROOF = false;
export function letterScanNote(status: string): string {
  const what = status === "delivered" ? "a delivery scan" : status === "out_for_delivery" ? "an out-for-delivery scan" : status === "in_transit" ? "a sorting scan" : "an update";
  return `USPS recorded ${what} for this envelope. Mail scans are information only and do not confirm delivery.`;
}

const USPS_SERVICE: Record<string, string> = { GroundAdvantage: "Ground Advantage", Priority: "Priority Mail", Express: "Priority Mail Express", First: "First-Class Mail", ParcelSelect: "Parcel Select", MediaMail: "Media Mail", LibraryMail: "Library Mail" };
/** Carrier and service names as the rest of the app already shows them, so a buyer-paid service still matches. */
export function easyPostCarrierName(carrier: string): string {
  if (/^usps/i.test(carrier)) return "USPS";
  if (/^ups/i.test(carrier)) return "UPS";
  if (/^fedex/i.test(carrier)) return "FedEx";
  if (/^dhl/i.test(carrier)) return "DHL";
  return carrier;
}
export function easyPostServiceName(carrier: string, service: string): string {
  if (/^usps/i.test(carrier)) return USPS_SERVICE[service] ?? service;
  return service.replace(/^(FEDEX|UPS|DHL)_/i, "").replace(/_/g, " ").toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
