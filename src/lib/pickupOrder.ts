// Which orders are Local Pickup, decided without waiting for the pickup-details request (pure, browser-safe).
// The checkout that creates every Local Pickup order stamps these two address values, so a pickup order is
// recognised on the very first render and never shows shipping deadlines, shipping scans or shipping statuses.
export const PICKUP_SHIP_NAME = "Local Pickup";
export const PICKUP_SHIP_ADDRESS = "In-person handover (no shipping)";

type OrderLike = { id?: string | null; ship_name?: string | null; ship_address?: string | null };

export function isLocalPickupOrder(o: OrderLike, pickups: Record<string, unknown> = {}): boolean {
  if (o.id && pickups[o.id]) return true;
  return o.ship_name === PICKUP_SHIP_NAME && o.ship_address === PICKUP_SHIP_ADDRESS;
}

/** One address line from the parts that exist; missing parts are left out instead of printing "null". */
export function addressLine(parts: Array<string | null | undefined>): string {
  return parts.map((p) => (p ?? "").trim()).filter((p) => p && p.toLowerCase() !== "null").join(", ");
}
