import { z } from "zod";
import { teamTestBackend, outsideProduction, isolatedDraftBackend, nonSandboxPaymentSettingsPresent } from "./teamTestEnvironment";
export const LIVE_TEST_ORDER = "d8e9c074-4524-4638-bb88-5cd986f56853";
export const LIVE_TEST_SELLER = "a07b5644-b41f-4e99-a584-d056653b7e68";
export const LIVE_TEST_BUYER = "f3d565e4-6b89-4913-84bf-d3bf8194eed2";
const text = z.string().trim().min(1).max(120);
// USPS needs a first and last name (two words), and Shippo/USPS require the sender's email and phone to buy a label.
const personName = text.refine(v => v.split(/\s+/).filter(Boolean).length >= 2, "Enter a first and last name (two words), as USPS requires.");
export const contactPhone = z.string().trim().max(30).default("").transform(v => v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")).refine(v => v === "" || /^[2-9]\d{2}[2-9]\d{6}$/.test(v), "Enter a 10-digit US phone number.");
export const contactEmail = z.string().trim().toLowerCase().max(254).default("").refine(v => v === "" || z.email().safeParse(v).success, "Enter a valid email address.");
export const shippingAddressSchema = z.object({ name: personName, street1: text, street2: z.string().trim().max(100).default(""), city: text, state: z.string().trim().toUpperCase().length(2), zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit or ZIP+4 code."), country: z.literal("US"), email: contactEmail, phone: contactPhone }).strict();
export const liveParcelSchema = z.object({ weightOz: z.number().positive().max(1120), lengthIn: z.number().min(6).max(108), widthIn: z.number().min(3).max(108), heightIn: z.number().min(0.25).max(108), packaging: z.enum(["regular_envelope", "rigid_mailer", "small_box"]), packagingConfirmed: z.boolean() }).strict();
/** Stored details may predate the contact fields; this reads them without requiring sender contact. */
export const storedShipmentSchema = z.object({ orderId: z.literal(LIVE_TEST_ORDER), sender: shippingAddressSchema, recipient: shippingAddressSchema, parcel: liveParcelSchema }).strict();
/** Every field USPS and Shippo require before a live label can be bought, listed for the Owner checklist. */
export function labelRequirementProblems(d: { sender: { email: string; phone: string }; parcel: LiveParcel }): string[] {
  const out: string[] = [];
  if (!d.sender.email) out.push("Sender email is required by USPS to buy a label.");
  if (!d.sender.phone) out.push("Sender phone number is required by USPS to buy a label.");
  const parcel = parcelProblem(d.parcel); if (parcel) out.push(parcel);
  return out;
}
/** Saved details must carry the sender contact USPS requires; package checks run at quote time as before. */
export const liveShippingInput = storedShipmentSchema.superRefine((d, ctx) => {
  if (!d.sender.email) ctx.addIssue({ code: "custom", path: ["sender", "email"], message: "Sender email is required by USPS to buy a label." });
  if (!d.sender.phone) ctx.addIssue({ code: "custom", path: ["sender", "phone"], message: "Sender phone number is required by USPS to buy a label." });
});
export type LiveShippingInput = z.infer<typeof liveShippingInput>;
export type LiveAddress = z.infer<typeof shippingAddressSchema>;
export type LiveParcel = z.infer<typeof liveParcelSchema>;
/** The exact address body sent to Shippo; contact fields are included whenever present. */
export function shippoAddress(a: LiveAddress) {
  return { name: a.name, street1: a.street1, street2: a.street2, city: a.city, state: a.state, zip: a.zip, country: a.country, ...(a.email ? { email: a.email } : {}), ...(a.phone ? { phone: a.phone } : {}) };
}
/** Confirms Shippo kept the contact details it was sent (an address object or a shipment's embedded address). */
export function contactTransmitted(sent: LiveAddress, got: any): boolean {
  if (!got || typeof got !== "object") return false;
  const phone = String(got.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return (!sent.email || String(got.email ?? "").toLowerCase() === sent.email) && (!sent.phone || phone === sent.phone);
}
export function assertLiveShippingEnvironment(env: Record<string, string | undefined>, orderId: string): void {
  if (orderId !== LIVE_TEST_ORDER || !teamTestBackend(env) || !outsideProduction(env) || isolatedDraftBackend(env)) throw new Error("Live shipping is restricted to the authorized Team Testing order.");
  if (nonSandboxPaymentSettingsPresent(env)) throw new Error("Remove non-sandbox payment settings before live shipment testing.");
  if (!env["STRIPE_TEST_SECRET_KEY"]?.startsWith("sk_test_") || !env["SHIPPO_API_KEY"]?.startsWith("shippo_test_") || !env["SHIPPO_LIVE_API_KEY"]?.startsWith("shippo_live_")) throw new Error("Separate test payment, test shipping and live shipping settings are required.");
}
export function parcelProblem(p: LiveParcel): string | null {
  if (p.packaging === "regular_envelope") return "A regular letter envelope is not approved for this tracked parcel test. Use protective parcel packaging and measure it after packing.";
  if (!p.packagingConfirmed) return "Confirm the final packed measurements and USPS parcel eligibility before requesting the purchase quote.";
  if (p.lengthIn < p.widthIn || p.lengthIn < p.heightIn || p.lengthIn + 2 * (p.widthIn + p.heightIn) > 130) return "The parcel exceeds USPS Ground Advantage dimensions or its length is not the longest side.";
  return null;
}
export function purchaseApprovalProblem(row: { rate_id: string | null; quote_cents: number | null; revision: string; approved_rate_id: string | null; approved_cents: number | null; approved_revision: string | null; quote_expires_at: string | null; purchase_state: string; packaging_confirmed: boolean }, now = Date.now()): string | null {
  if (row.purchase_state !== "unapproved" && row.purchase_state !== "failed") return "A purchase already exists or needs reconciliation. Do not retry.";
  if (!row.packaging_confirmed || !row.rate_id || !row.quote_cents || row.approved_rate_id !== row.rate_id || row.approved_cents !== row.quote_cents || row.approved_revision !== row.revision) return "Separate Owner purchase approval for this exact quote is required.";
  if (!row.quote_expires_at || Date.parse(row.quote_expires_at) <= now) return "The quote expired. Request a new quote and separate purchase approval.";
  return null;
}
export const quoteApprovalInput = z.object({ orderId: z.literal(LIVE_TEST_ORDER), rateId: z.string().min(1).max(100), cents: z.number().int().positive(), revision: z.string().uuid() }).strict();
type ControlRow = Parameters<typeof purchaseApprovalProblem>[0] & { label_url?: string | null; sender?: unknown; recipient?: unknown; parcel?: unknown };
/** Which step of Get quote → Approve quote → Purchase label → Download label the Owner may take now. */
export function shipmentControls(row: ControlRow | null | undefined, form: { dirty: boolean; packaging: LiveParcel["packaging"]; packagingConfirmed: boolean }, now = Date.now()) {
  const open = !!row && (row.purchase_state === "unapproved" || row.purchase_state === "failed");
  const quoteLive = !!row && !!row.rate_id && !!row.quote_cents && !!row.quote_expires_at && Date.parse(row.quote_expires_at) > now;
  const approved = !!row && !form.dirty && open && quoteLive && row.approved_rate_id === row.rate_id && row.approved_cents === row.quote_cents && row.approved_revision === row.revision;
  const saved = row ? storedShipmentSchema.safeParse({ orderId: LIVE_TEST_ORDER, sender: row.sender, recipient: row.recipient, parcel: row.parcel }) : null;
  const missing = !row ? ["Save the shipping details first."] : !saved?.success ? ["Saved shipping details are incomplete. Check every field and save again."] : labelRequirementProblems(saved.data);
  const ready = missing.length === 0;
  return {
    missing,
    canQuote: open && !form.dirty && ready && form.packagingConfirmed && form.packaging !== "regular_envelope",
    canApprove: open && !form.dirty && ready && quoteLive && !!row?.packaging_confirmed && !approved,
    approved,
    canPurchase: approved && ready && !!row && purchaseApprovalProblem(row, now) === null,
    quoteExpired: !!row?.rate_id && !quoteLive,
    canDownload: row?.purchase_state === "purchased" && /^https:\/\//.test(row.label_url ?? ""),
  };
}

/** Shippo's own reason for a refused label, trimmed to plain text for the Owner screen. */
export function carrierMessage(tx: { messages?: unknown } | null | undefined): string | null {
  const list = Array.isArray(tx?.messages) ? tx.messages : [];
  const parts = list.map((m: any) => {
    const text = typeof m?.text === "string" ? m.text.replace(/\s+/g, " ").trim() : "";
    if (!text) return "";
    const head = [typeof m?.source === "string" ? m.source : "", typeof m?.code === "string" ? `(${m.code})` : ""].filter(Boolean).join(" ");
    return head ? `${head}: ${text}` : text;
  }).filter(Boolean);
  return parts.length ? parts.join(" ").slice(0, 500) : null;
}
/** A failed attempt may be followed by a new one only if Shippo still shows it refused, live, without a label and without any payment. */
export function priorAttemptProblem(tx: any, expectedId: string): string | null {
  const stop = "The earlier label attempt could not be confirmed as uncharged in Shippo. Purchase is locked until it is reconciled.";
  if (!tx || tx.object_id !== expectedId || tx.test === true) return stop;
  if (tx.status !== "ERROR") return stop;
  if ((typeof tx.tracking_number === "string" && tx.tracking_number) || (typeof tx.label_url === "string" && tx.label_url)) return stop;
  const payments = tx.billing?.payments;
  if (!Array.isArray(payments) || payments.length > 0) return stop;
  return null;
}
