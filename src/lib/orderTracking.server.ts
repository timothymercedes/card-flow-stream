// Turns on carrier delivery updates for a tracking number a seller typed in by hand.
// Delivery (and so the payout release) is only ever recorded by the signed carrier webhook; this only subscribes to it.
import { CARRIER_NAME, carrierToken, validatedCarrierFromTracking } from "./carrierTracking";

export type TrackingRegistrationStatus = "registered" | "unsupported_carrier" | "provider_failed" | "no_tracking" | "test_mode" | "carrier_needed";

type OrderRow = { id: string; seller_id: string | null; tracking_number: string | null; carrier: string | null };
type Deps = {
  readOrder: (orderId: string) => Promise<OrderRow | null>;
  register: (carrier: string, trackingNumber: string, metadata: string) => Promise<boolean>;
  logEvent: (orderId: string, message: string, raw: Record<string, unknown>) => Promise<void>;
  /** Test-mode carrier records cannot follow genuine production parcels. */
  testMode?: boolean;
  /** Saves the carrier the number itself names on an order saved without one; true only when that order was changed. */
  saveCarrier?: (orderId: string, carrier: string, trackingNumber: string) => Promise<boolean>;
};

export async function registerSellerOrderTracking(deps: Deps, userId: string, orderId: string): Promise<{ status: TrackingRegistrationStatus }> {
  const order = await deps.readOrder(orderId);
  // The tracking number and carrier come from the saved order, never from the browser.
  if (!order || order.seller_id !== userId) throw new Error("Order not found");
  const tracking = order.tracking_number?.trim();
  if (!tracking) return { status: "no_tracking" };
  // A number typed by hand is the seller's own statement: the record says so, and says where the carrier came from.
  let carrier = order.carrier?.trim() || null;
  let carrierSource: "seller_selected" | "tracking_number_format" | null = carrier ? "seller_selected" : null;
  if (!carrier) {
    const found = validatedCarrierFromTracking(tracking);
    if (found && deps.saveCarrier && (await deps.saveCarrier(order.id, CARRIER_NAME[found], tracking))) { carrier = CARRIER_NAME[found]; carrierSource = "tracking_number_format"; }
  }
  const origin = { tracking_source: "seller_entered", carrier_source: carrierSource };
  const token = carrierToken(carrier, tracking);
  if (!carrier && !token) {
    await deps.logEvent(order.id, "No carrier is saved with this tracking number and the number does not name one; the seller must choose the carrier", { ...origin, carrier: null, registered: false });
    return { status: "carrier_needed" };
  }
  if (!token) {
    await deps.logEvent(order.id, "Carrier can't be followed automatically; delivery must be confirmed another way", { ...origin, carrier, registered: false });
    return { status: "unsupported_carrier" };
  }
  if (deps.testMode) {
    await deps.logEvent(order.id, `Carrier updates not turned on: shipping service is in test mode (${token})`, { ...origin, carrier: token, registered: false, test_mode: true });
    return { status: "test_mode" };
  }
  // Metadata = order id, so the webhook ties every scan to this order (and ignores it if the number is later replaced).
  const ok = await deps.register(token, tracking, order.id);
  await deps.logEvent(order.id, ok ? `Carrier updates turned on (${token})` : `Automatic updates are unavailable for this tracking number (${token}). EasyPost labels are followed automatically; external-label tracker registration is not released.`, { ...origin, carrier: token, registered: ok });
  return { status: ok ? "registered" : "provider_failed" };
}
