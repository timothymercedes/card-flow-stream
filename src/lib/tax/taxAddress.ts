/**
 * The address sales tax is worked out for: where the goods are delivered.
 * The order's own ship-to address wins (a buyer can ship one order somewhere other than their saved address);
 * the saved address is used only while the order has no complete ship-to yet. Never the seller's location.
 */
export type OrderShipTo = { ship_address?: string | null; ship_city?: string | null; ship_state?: string | null; ship_zip?: string | null; ship_country?: string | null };
export type SavedAddress = { address_line1?: string | null; address_city?: string | null; address_state?: string | null; address_zip?: string | null; address_country?: string | null };
export type TaxAddress = { buyerCountry: string; buyerState: string | null; buyerPostalCode: string | null; buyerLine1: string | null; buyerCity: string | null };

const t = (v: unknown) => String(v ?? "").trim();

// Names to postal codes only (older addresses were saved as "New York"); this holds no tax rates.
const STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC", "washington dc": "DC", "washington d.c.": "DC",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI",
  minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
  "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "puerto rico": "PR", guam: "GU", "u.s. virgin islands": "VI", "us virgin islands": "VI", "american samoa": "AS", "northern mariana islands": "MP",
};
/** Every code a US delivery address may carry: states, DC, territories and military mail. */
export const US_STATE_CODE_SET: ReadonlySet<string> = new Set([...Object.values(STATE_CODES), "AA", "AE", "AP"]);
/** "New york" -> "NY"; a two-letter code is kept; anything unknown is passed on unchanged so the tax step refuses it instead of guessing. */
export function stateCode(v: unknown): string | null {
  const raw = t(v);
  if (!raw) return null;
  return STATE_CODES[raw.toLowerCase().replace(/\s+/g, " ")] ?? raw.toUpperCase();
}

export function taxAddress(order: OrderShipTo | null | undefined, saved: SavedAddress | null | undefined): TaxAddress {
  // A US ship-to needs its state and ZIP; a ship-to in another country is used as soon as the country is named.
  const orderCountry = t(order?.ship_country).toUpperCase();
  const abroad = !!orderCountry && !["US", "USA", "UNITED STATES"].includes(orderCountry);
  const fromOrder = !!order && (abroad || (!!t(order.ship_zip) && !!t(order.ship_state)));
  const rawCountry = ((fromOrder ? t(order.ship_country) : t(saved?.address_country)) || "US").toUpperCase();
  const country = rawCountry === "USA" || rawCountry === "UNITED STATES" ? "US" : rawCountry;
  const pick = (a: unknown, b: unknown) => t(fromOrder ? a : b) || null;
  return {
    buyerCountry: country,
    buyerState: stateCode(pick(order?.ship_state, saved?.address_state)),
    buyerPostalCode: pick(order?.ship_zip, saved?.address_zip),
    buyerLine1: pick(order?.ship_address, saved?.address_line1),
    buyerCity: pick(order?.ship_city, saved?.address_city),
  };
}

/** Changes whenever any part of the tax address changes, so a quote is asked again before payment. */
export const taxAddressStamp = (a: SavedAddress | null | undefined) => [a?.address_country, a?.address_state, a?.address_zip, a?.address_city, a?.address_line1].map(t).join("|").toUpperCase();
