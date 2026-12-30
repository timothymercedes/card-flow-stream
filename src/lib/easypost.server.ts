// Server-only EasyPost client. Postage here is paid from PullBid Live's one EasyPost wallet; sellers hold no
// EasyPost account. The production key is used only after the Owner's release setting; until then every call is
// test mode and costs nothing.
import { createHmac, timingSafeEqual } from "crypto";
import { outsideProduction } from "./teamTestEnvironment";
import { onLiveSite } from "./paymentClients.server";

const BASE = "https://api.easypost.com/v2";
export type EasyPostMode = "test" | "production";
export const EASYPOST_RELEASE_SETTING = "EASYPOST_LIVE_RELEASED";

/** The key this backend may use. Outside the app's own backend, and before the Owner's release, only the test key. */
export function easyPostKey(env: Record<string, string | undefined>, servedFromLiveSite: () => boolean = onLiveSite): { key: string; mode: EasyPostMode } | null {
  const live = env["EASYPOST_API_KEY"];
  // Real postage is bought only by the published site. The preview takes test payments, so real postage there would be
  // paid for with a test card; with the running app's own settings the request's address must be the published site.
  const siteAllows = env !== process.env || servedFromLiveSite();
  if (live && /^EZAK/.test(live) && env[EASYPOST_RELEASE_SETTING] === "true" && !outsideProduction(env) && siteAllows) return { key: live, mode: "production" };
  const test = env["EASYPOST_TEST_API_KEY"];
  return test && /^EZTK/.test(test) ? { key: test, mode: "test" } : null;
}

export type EasyPostAnswer<T> = { status: number | null; ok: boolean; body: T | null; error: string | null };
/** One call. A status of null means no answer arrived (timeout or dropped connection): the outcome is unknown. */
export async function easyPost<T = any>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }, env: Record<string, string | undefined> = process.env): Promise<EasyPostAnswer<T>> {
  const k = easyPostKey(env);
  if (!k) return { status: 401, ok: false, body: null, error: "EasyPost is not configured" };
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Basic ${Buffer.from(`${k.key}:`).toString("base64")}`, "Content-Type": "application/json" },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(init?.timeoutMs ?? 20_000),
    });
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    const error = res.ok ? null : String(body?.error?.message ?? `EasyPost answered ${res.status}`).slice(0, 300);
    return { status: res.status, ok: res.ok, body: body as T | null, error };
  } catch (e) {
    return { status: null, ok: false, body: null, error: e instanceof Error ? e.message.slice(0, 200) : "no answer" };
  }
}

export type EasyPostAddress = { name: string; street1: string; street2?: string; city: string; state: string; zip: string; country: string; phone?: string; email?: string };
export type EasyPostParcel = { weightOz: number; lengthIn?: number; widthIn?: number; heightIn?: number; predefined?: "Letter" };
export type EasyPostRate = { id: string; carrier: string; service: string; rate: string; delivery_days?: number | null };
export type EasyPostShipment = {
  id: string; mode: EasyPostMode; reference?: string | null; rates?: EasyPostRate[]; selected_rate?: EasyPostRate | null;
  tracking_code?: string | null; refund_status?: string | null; insurance?: string | null;
  postage_label?: { label_url?: string | null } | null; tracker?: { id?: string; public_url?: string | null; status?: string | null } | null;
  fees?: { type: string; amount: string }[]; options?: Record<string, unknown>;
  to_address?: { zip?: string | null; country?: string | null; verifications?: { delivery?: { success?: boolean; errors?: { message?: string }[] } } } | null;
  from_address?: { zip?: string | null; country?: string | null } | null;
};

export function createShipment(input: { from: EasyPostAddress; to: EasyPostAddress; parcel: EasyPostParcel; reference: string; signature?: boolean; nonmachinable?: boolean; verifyDelivery?: boolean; timeoutMs?: number }) {
  const parcel = input.parcel.predefined
    ? { predefined_package: input.parcel.predefined, weight: input.parcel.weightOz }
    : { weight: input.parcel.weightOz, length: input.parcel.lengthIn, width: input.parcel.widthIn, height: input.parcel.heightIn };
  const options: Record<string, unknown> = { label_format: "PDF" };
  if (input.signature) options["delivery_confirmation"] = "SIGNATURE";
  if (input.nonmachinable) options["machinable"] = false;
  return easyPost<EasyPostShipment>("/shipments", { method: "POST", body: { shipment: {
    from_address: input.from, return_address: input.from,
    to_address: input.verifyDelivery ? { ...input.to, verify: ["delivery"] } : input.to,
    parcel, options, reference: input.reference,
  } }, ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}) });
}
export const getShipment = (id: string) => easyPost<EasyPostShipment>(`/shipments/${encodeURIComponent(id)}`);
export const buyShipment = (id: string, rateId: string, insureUsd?: string) =>
  easyPost<EasyPostShipment>(`/shipments/${encodeURIComponent(id)}/buy`, { method: "POST", body: { rate: { id: rateId }, ...(insureUsd ? { insurance: insureUsd } : {}) }, timeoutMs: 30_000 });
export const refundShipment = (id: string) => easyPost<EasyPostShipment>(`/shipments/${encodeURIComponent(id)}/refund`, { method: "POST" });

/** Everything EasyPost charged for one bought shipment, in cents: postage, insurance and any label fee. */
export function shipmentCostCents(s: EasyPostShipment): number {
  const fees = (s.fees ?? []).reduce((a, f) => a + Math.round(Number(f.amount) * 100), 0);
  return fees > 0 ? fees : Math.round(Number(s.selected_rate?.rate ?? 0) * 100);
}
/** EasyPost refund states in the words the label records already use. */
export function refundStatus(s: string | null | undefined): "QUEUED" | "SUCCESS" | "ERROR" {
  const v = String(s ?? "").toLowerCase();
  return v === "refunded" ? "SUCCESS" : v === "rejected" || v === "not_applicable" ? "ERROR" : "QUEUED";
}

/**
 * EasyPost signs each notice with the secret given when the webhook was created: the X-Hmac-Signature header is
 * "hmac-sha256-hex=" + HMAC-SHA256(secret in NFKD form, raw body). Fails closed with no secret.
 */
export function verifyEasyPostWebhook(rawBody: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  try {
    const expected = `hmac-sha256-hex=${createHmac("sha256", secret.normalize("NFKD")).update(rawBody, "utf8").digest("hex")}`;
    const a = Buffer.from(header.trim()), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}

/** Uses the same existing address-check contract, now backed only by EasyPost. No postage is purchased. */
export async function validateEasyPostAddress(address: { name: string; street1: string; street2?: string; city: string; state: string; zip: string; country: string }) {
  const response = await easyPost<{ street1?: string; street2?: string; city?: string; state?: string; zip?: string; verifications?: { delivery?: { success?: boolean; errors?: { message?: string }[] } } }>('/addresses', { method: 'POST', body: { address, verify: ['delivery'] } });
  const result = response.body, checked = result?.verifications?.delivery;
  if (!response.ok || typeof checked?.success !== 'boolean') return null;
  return { ...result, validation_results: { is_valid: checked.success, messages: (checked.errors ?? []).map(e => ({ text: e.message ?? '' })) } };
}
