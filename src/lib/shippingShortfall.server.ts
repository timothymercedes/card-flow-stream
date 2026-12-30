// Server-only reads and the dispute action for a seller's own shipping cost differences.
// Both run as the signed-in seller, so the database decides whose rows these are.
import { labelEnvironment } from "./shippingMargin";
import { easyPostKey } from "./easypost.server";
import { openCreditCents, openHeldCents, type ShippingShortfallView } from "./shippingShortfall";

type Db = { rpc: (fn: string, args?: any) => any; from?: (table: string) => any };
const notInstalled = (e: any) => e?.code === "PGRST202" || e?.code === "42883";
const n = (v: unknown) => Number(v ?? 0) || 0;
/**
 * Label records the app is working with. EasyPost buys all platform postage, so its key in use decides: real labels with
 * the production key, test labels with the test key. The retired Shippo key is consulted only when EasyPost is not set up.
 */
export const postageEnvironment = (env: Record<string, string | undefined> = process.env): "production" | "test" =>
  easyPostKey(env)?.mode ?? labelEnvironment(env["SHIPPO_API_KEY"]) ?? "production";
const environment = () => postageEnvironment();

export async function readMyShippingShortfalls(db: Db, sellerId?: string): Promise<ShippingShortfallView> {
  const { data, error } = await db.rpc("my_shipping_shortfalls");
  if (error) {
    if (!notInstalled(error)) console.error("[shipping-shortfall] read", error.code, error.message);
    return { installed: false, rows: [], creditCents: 0, heldCents: 0 };
  }
  const env = environment();
  // Staff may read every seller's credits, so the seller's own are asked for by name; a missing table means none.
  const credits = sellerId && db.from ? await db.from("seller_earnings_credits").select("amount_cents,used_cents").eq("seller_id", sellerId).eq("environment", env).limit(1000) : null;
  const holds = sellerId && db.from ? await db.from("seller_shipping_holds").select("amount_cents,applied_cents,released_cents").eq("seller_id", sellerId).eq("environment", env).limit(1000) : null;
  return {
    heldCents: holds && !holds.error ? openHeldCents(holds.data ?? []) : 0,
    installed: true, creditCents: credits && !credits.error ? openCreditCents(credits.data ?? []) : 0,
    rows: ((data ?? []) as any[]).filter((r) => r.environment === env).map((r) => ({
      orderId: String(r.order_id), shortfallCents: n(r.shortfall_cents), yourShareCents: n(r.your_share_cents), underReviewCents: n(r.under_review_cents),
      settledCents: n(r.settled_cents), buyerShippingCents: n(r.buyer_shipping_cents), labelChargeCents: n(r.label_charge_cents), origin: String(r.origin),
      state: String(r.state), reasonCode: r.reason_code ?? null, explanation: r.explanation ?? null, canDispute: r.can_dispute === true, openedAt: String(r.opened_at),
    })),
  };
}

export async function disputeMyShippingShortfall(db: Db, orderId: string, note: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await db.rpc("dispute_shipping_shortfall", { _order_id: orderId, _note: note, _environment: environment() });
  if (!error) return { ok: true };
  if (notInstalled(error)) return { ok: false, message: "Shipping cost reviews aren't available yet." };
  const known = ["Please explain the dispute in 10 to 1000 characters", "This shipping charge cannot be disputed here", "This shipping charge was already settled; contact support", "Shipping charge not found"];
  const text = String(error.message ?? "");
  console.error("[shipping-shortfall] dispute", error.code, text);
  return { ok: false, message: known.find((k) => text.includes(k)) ?? "The dispute could not be sent. Please try again." };
}
