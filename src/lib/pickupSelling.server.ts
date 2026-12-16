// Seller side of Local Pickup: private pickup places, how a listing can be received, Explore Nearby, and fixing the
// meeting place with its sales tax before payment. Every step is a service-only database step taking the VERIFIED
// member id. A pickup address or map position never leaves this module towards a shopper.
import { pickupProtectionFeeCents } from "./pickupProtection";
import { quotePickupTax, type PickupTaxApi } from "./pickupTax.server";
import { assertPickupStaff } from "./pickupCenter.server";

type Db = any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42501"]);
export type SellingResult<T = unknown> = ({ ok: true } & T) | { ok: false; unavailable: boolean; error: string };
function refuse(error: { code?: string; message?: string }): { ok: false; unavailable: boolean; error: string } {
  if (MISSING.has(error.code ?? "") || /switched off/i.test(error.message ?? "")) return { ok: false, unavailable: true, error: "Local Pickup isn't open yet." };
  if (error.code === "P0001" && error.message) { const m = error.message.trim(); return { ok: false, unavailable: false, error: m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith(".") ? "" : ".") }; }
  console.error("[pickup-selling]", error.code, error.message);
  return { ok: false, unavailable: false, error: "That didn't go through. Please try again." };
}

export type PickupPlace = { id: string; label: string | null; address: string; city: string; state: string; postalCode: string; latitude: number; longitude: number; areaLabel: string };
export type PickupPlaceInput = Omit<PickupPlace, "id" | "latitude" | "longitude"> & { id: string | null; latitude: number | null; longitude: number | null };

/**
 * Checks a US street address and finds its map position with the US Census Bureau geocoder (public, no key), so a
 * seller never has to stand at a place to register it. Only the address is sent. The arrival check at handovers is unchanged.
 */
export async function geocodeUsAddress(p: { address: string; city: string; state: string; postalCode: string }, fetcher: typeof fetch = fetch): Promise<{ latitude: number; longitude: number; zip: string } | null> {
  const url = new URL("https://geocoding.geo.census.gov/geocoder/locations/address");
  url.searchParams.set("street", p.address); url.searchParams.set("city", p.city); url.searchParams.set("state", p.state);
  url.searchParams.set("zip", p.postalCode.slice(0, 5)); url.searchParams.set("benchmark", "Public_AR_Current"); url.searchParams.set("format", "json");
  try {
    const r = await fetcher(url.toString(), { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const m = (await r.json())?.result?.addressMatches?.[0];
    const x = Number(m?.coordinates?.x), y = Number(m?.coordinates?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { latitude: y, longitude: x, zip: String(m?.addressComponents?.zip ?? "") };
  } catch { return null; }
}
export type ListingPickupMode = "shipping" | "pickup" | "both";
export type NearbyPickup = { listingId: string; mode: "pickup" | "both"; areaLabel: string; distanceMiles: number };

/** The seller's own places, address included: only ever returned to that seller. */
export async function listPlaces(db: Db, sellerId: string): Promise<{ installed: boolean; places: PickupPlace[] }> {
  const { data, error } = await db.from("pickup_places").select("id,label,address,city,state,postal_code,latitude,longitude,area_label").eq("seller_id", sellerId).eq("active", true).order("created_at");
  if (error) { if (!MISSING.has(error.code ?? "")) console.error("[pickup-selling] places", error.code, error.message); return { installed: false, places: [] }; }
  return { installed: true, places: ((data ?? []) as any[]).map((p) => ({ id: String(p.id), label: p.label ?? null, address: String(p.address), city: String(p.city), state: String(p.state), postalCode: String(p.postal_code), latitude: Number(p.latitude), longitude: Number(p.longitude), areaLabel: String(p.area_label) })) };
}
export async function savePlace(db: Db, sellerId: string, input: PickupPlaceInput, fetcher: typeof fetch = fetch): Promise<SellingResult<{ id: string }>> {
  let p = input;
  if (p.latitude == null || p.longitude == null) {
    const g = await geocodeUsAddress(p, fetcher);
    if (!g) return { ok: false, unavailable: false, error: "We couldn't find that address. Check the street, city, state and ZIP, or set the map position from your device." };
    if (g.zip && g.zip !== p.postalCode.slice(0, 5)) return { ok: false, unavailable: false, error: `That street address is in ZIP ${g.zip}, not ${p.postalCode.slice(0, 5)}. Please correct the ZIP.` };
    p = { ...p, latitude: g.latitude, longitude: g.longitude };
  }
  const { data, error } = await db.rpc("pickup_place_save", { _seller: sellerId, _id: p.id, _label: p.label, _address: p.address, _city: p.city, _state: p.state, _postal_code: p.postalCode, _country: "US", _lat: p.latitude, _lng: p.longitude, _area_label: p.areaLabel });
  return error ? refuse(error) : { ok: true, id: String(data) };
}
export async function archivePlace(db: Db, sellerId: string, id: string): Promise<SellingResult<{ listingsChanged: number }>> {
  const { data, error } = await db.rpc("pickup_place_archive", { _seller: sellerId, _id: id });
  return error ? refuse(error) : { ok: true, listingsChanged: Number((data as any)?.listings_changed ?? 0) };
}
export async function setListingPickup(db: Db, sellerId: string, listingId: string, mode: ListingPickupMode, placeId: string | null): Promise<SellingResult> {
  const { error } = await db.rpc("pickup_listing_set", { _seller: sellerId, _listing_id: listingId, _mode: mode, _place_id: placeId });
  return error ? refuse(error) : { ok: true };
}
/** What any shopper may see for these listings: pickup offered or not, and the public area. */
export async function listingPickupPublic(db: Db, listingIds: string[]): Promise<Record<string, { mode: "pickup" | "both"; areaLabel: string }>> {
  if (listingIds.length === 0) return {};
  const { data, error } = await db.rpc("pickup_listing_public", { _listing_ids: listingIds.slice(0, 200) });
  if (error) { if (!MISSING.has(error.code ?? "")) console.error("[pickup-selling] public", error.code, error.message); return {}; }
  return Object.fromEntries(((data ?? []) as any[]).map((r) => [String(r.listing_id), { mode: r.mode === "pickup" ? "pickup" : "both", areaLabel: String(r.area_label) }]));
}
export async function exploreNearby(db: Db, q: { latitude: number; longitude: number; radiusMiles: number; limit: number; offset: number }): Promise<{ open: boolean; items: NearbyPickup[] }> {
  const { data, error } = await db.rpc("pickup_nearby", { _lat: q.latitude, _lng: q.longitude, _radius_miles: q.radiusMiles, _limit: q.limit, _offset: q.offset });
  if (error) { if (!MISSING.has(error.code ?? "")) console.error("[pickup-selling] nearby", error.code, error.message); return { open: false, items: [] }; }
  return { open: true, items: ((data ?? []) as any[]).map((r) => ({ listingId: String(r.listing_id), mode: r.mode === "pickup" ? "pickup" : "both", areaLabel: String(r.area_label), distanceMiles: Number(r.distance_miles) })) };
}

export type PickupArea = { label: string; latitude: number; longitude: number };
/** City or ZIP search for Explore Nearby: public reference places only (centre of a ZIP area or a city), never a member's place. */
export async function findArea(db: Db, query: string): Promise<{ open: boolean; areas: PickupArea[] }> {
  const { data, error } = await db.rpc("pickup_area_find", { _query: query });
  if (error) { if (!MISSING.has(error.code ?? "")) console.error("[pickup-selling] area", error.code, error.message); return { open: false, areas: [] }; }
  return { open: true, areas: ((data ?? []) as any[]).map((r) => ({ label: String(r.label), latitude: Number(r.latitude), longitude: Number(r.longitude) })) };
}

export type PickupCheckoutQuote =
  | { ok: true; merchandiseCents: number; protectionFeeCents: number; taxCents: number; shippingCents: 0; subtotalCents: number }
  | { ok: false; reason: "not_pickup" | "bad_place" | "tax_unavailable" | "not_set_up" | "unavailable"; buyerMessage: string };
/**
 * Called by trusted checkout code for an UNPAID pickup order: reads the seller's private place, asks the tax service about
 * that exact address, and fixes both on the order. The answer carries amounts only. Card processing is added by the
 * existing checkout rules, not here.
 */
export async function fixPickupPlaceAndTax(db: Db, tax: PickupTaxApi, p: { orderId: string; listingId: string; merchandiseCents: number; environment: "sandbox" | "live"; taxCode?: string }): Promise<PickupCheckoutQuote> {
  const place = await db.rpc("pickup_listing_tax_place", { _listing_id: p.listingId });
  if (place.error) { if (!MISSING.has(place.error.code ?? "")) console.error("[pickup-selling] tax place", place.error.code, place.error.message); return { ok: false, reason: "unavailable", buyerMessage: "Local Pickup isn't open yet." }; }
  const pl = place.data as { place_id: string; address: string; city: string; state: string; postal_code: string; country: string } | null;
  if (!pl) return { ok: false, reason: "not_pickup", buyerMessage: "This item isn't offered for local pickup." };
  const answer = await quotePickupTax(tax, { environment: p.environment, orderRef: p.orderId, merchandiseCents: p.merchandiseCents, place: { address: pl.address, city: pl.city, state: pl.state, postalCode: pl.postal_code, country: pl.country }, ...(p.taxCode ? { taxCode: p.taxCode } : {}) });
  if (!answer.ok) return { ok: false, reason: answer.reason, buyerMessage: answer.buyerMessage };
  const lock = await db.rpc("pickup_lock_place", { _order_id: p.orderId, _place_id: pl.place_id, _tax_cents: answer.taxCents, _tax_provider: "stripe_tax", _tax_reference: answer.reference, _tax_jurisdiction: answer.jurisdiction });
  if (lock.error) { const r = refuse(lock.error); return { ok: false, reason: "unavailable", buyerMessage: r.error }; }
  const fee = pickupProtectionFeeCents(p.merchandiseCents);
  return { ok: true, merchandiseCents: p.merchandiseCents, protectionFeeCents: fee, taxCents: answer.taxCents, shippingCents: 0, subtotalCents: p.merchandiseCents + fee + answer.taxCents };
}

/** Staff: approve one more reschedule for one person on one pickup. */
export async function grantReschedule(db: Db, actorId: string, orderId: string, userId: string, reason: string, waiveNotice: boolean): Promise<SellingResult> {
  await assertPickupStaff(db, actorId);
  const { error } = await db.rpc("pickup_grant_reschedule", { _actor: actorId, _order_id: orderId, _user: userId, _reason: reason, _waive_notice: waiveNotice });
  return error ? refuse(error) : { ok: true };
}
/** Staff: require a member to verify their ID again (revoked or suspected fraud), with a written reason. */
export async function requireReverification(db: Db, actorId: string, userId: string, kind: "revoked" | "fraud_suspected", note: string): Promise<SellingResult> {
  await assertPickupStaff(db, actorId);
  const { error } = await db.rpc("pickup_require_reverification", { _actor: actorId, _user: userId, _kind: kind, _note: note });
  return error ? refuse(error) : { ok: true };
}
/** Why the member's ID does not count for pickups right now, or null when it does (or when the programme isn't installed). */
export async function identityReason(db: Db, userId: string): Promise<string | null> {
  const { data, error } = await db.rpc("pickup_identity_reason", { _user: userId });
  return error ? null : ((data as string | null) ?? null);
}
