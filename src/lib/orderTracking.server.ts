// Turns on carrier delivery updates for a tracking number a seller typed in by hand.
// Delivery (and so the payout release) is only ever recorded by the signed carrier webhook; this only subscribes to it.
import { carrierToken } from "./carrierTracking";

export type TrackingRegistrationStatus = "registered" | "unsupported_carrier" | "provider_failed" | "no_tracking" | "test_mode";

type OrderRow = { id: string; seller_id: string | null; tracking_number: string | null; carrier: string | null };
type Deps = {
  readOrder: (orderId: string) => Promise<OrderRow | null>;
  register: (carrier: string, trackingNumber: string, metadata: string) => Promise<boolean>;
  logEvent: (orderId: string, message: string, raw: Record<string, unknown>) => Promise<void>;
  /** Test-mode carrier records cannot follow genuine production parcels. */
  testMode?: boolean;
};

export async function registerSellerOrderTracking(deps: Deps, userId: string, orderId: string): Promise<{ status: TrackingRegistrationStatus }> {
  const order = await deps.readOrder(orderId);
  // The tracking number and carrier come from the saved order, never from the browser.
  if (!order || order.seller_id !== userId) throw new Error("Order not found");
  const tracking = order.tracking_number?.trim();
  if (!tracking) return { status: "no_tracking" };
  const token = carrierToken(order.carrier, tracking);
  if (!token) {
    await deps.logEvent(order.id, "Carrier can't be followed automatically; delivery must be confirmed another way", { carrier: order.carrier, registered: false });
    return { status: "unsupported_carrier" };
  }
  if (deps.testMode) {
    await deps.logEvent(order.id, `Carrier updates not turned on: shipping service is in test mode (${token})`, { carrier: token, registered: false, test_mode: true });
    return { status: "test_mode" };
  }
  // Metadata = order id, so the webhook ties every scan to this order (and ignores it if the number is later replaced).
  const ok = await deps.register(token, tracking, order.id);
  await deps.logEvent(order.id, ok ? `Carrier updates turned on (${token})` : `Automatic updates are unavailable for this tracking number (${token}). EasyPost labels are followed automatically; external-label tracker registration is not released.`, { carrier: token, registered: ok });
  return { status: ok ? "registered" : "provider_failed" };
}
