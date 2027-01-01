import { stateCode, US_STATE_CODE_SET } from './tax/taxAddress';

/**
 * A buyer's correction of the delivery address on a paid order that has not started shipping.
 * The address locks as soon as a label exists or its purchase has started (tracked labels and letter postage alike).
 * Nothing here charges or refunds: when tax or a destination-priced delivery service would differ, the change is refused
 * with the next step. Every sentence below has wording in every language (see src/i18n/p2).
 */
export type AddressCorrectionOrder = {
  buyer_id: string; payment_status: string; status: string; tracking_number: string | null; label_transaction_id: string | null;
  ship_state: string | null; ship_country: string | null; label_url?: string | null; label_purchased_at?: string | null;
  label_purchase_started_at?: string | null; envelope_mailed_at?: string | null; shipped_at?: string | null;
  ship_name?: string | null; ship_address?: string | null; ship_city?: string | null; ship_zip?: string | null;
  amount?: number | string | null; shipping_amount?: number | string | null; tax_cents?: number | null; taxable_subtotal_cents?: number | null;
  tax_jurisdiction?: string | null; delivery_choice?: unknown;
};

export const ADDRESS_CORRECTION_MESSAGES = {
  not_found: 'This order could not be found on your account. Refresh your orders and try again.',
  locked: 'Shipping has already started for this order, so its address can no longer be changed here. Contact Support right away if the package must go somewhere else.',
  region: 'This order was taxed for a different state or country, so its address cannot be changed here. Nothing was charged. Request a cancellation on this order and buy again with the new address, or contact Support.',
  state: 'Enter a US state name or its two-letter code, for example NY.',
  zip: 'Enter a 5-digit ZIP code or a ZIP+4 such as 14202-4228.',
  carrier_unavailable: 'The carrier could not validate this address right now. No change was saved.',
  carrier_invalid: 'The carrier could not verify this address. Check the street, city and ZIP.',
  tax_unavailable: 'Sales tax for the new address could not be confirmed right now, so the order address was not changed and nothing was charged. Try again in a moment, or contact Support.',
  tax_different: 'Sales tax at the new address is different from the tax paid on this order, so the address was not changed and nothing was charged. Request a cancellation on this order and buy again with the new address, or contact Support.',
  shipping_different: 'You paid for a delivery service priced for the original ZIP code, so the address was not changed and nothing was charged. Request a cancellation on this order and buy again with the new address, or contact Support.',
  concurrent: 'This order changed while you were editing. What you entered is still here; check the order and save again.',
  save_failed: 'The address could not be saved. No change was made.',
} as const;
export type AddressCorrectionCode = keyof typeof ADDRESS_CORRECTION_MESSAGES;

const t = (v: unknown) => String(v ?? '').trim();
const same = (a: unknown, b: unknown) => t(a).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim() === t(b).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** "usa", "United States" and "US" are one country; anything else is kept as its upper-case code. */
export function countryCode(v: unknown): string {
  const c = t(v).toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ');
  return !c || ['US', 'USA', 'UNITED STATES', 'UNITED STATES OF AMERICA'].includes(c) ? 'US' : c;
}
/** "14202", "14202-4228", "14202 4228" and "142024228" are accepted; the answer is "14202" or "14202-4228", else null. */
export function normalizeUsZip(v: unknown): string | null {
  const m = /^(\d{5})(?:[-\s]?(\d{4}))?$/.exec(t(v));
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]!) : null;
}
/** The order's state or country as tax was paid for it, compared by code: "New York", "new york" and "NY" are equal. */
export function sameTaxRegion(order: Pick<AddressCorrectionOrder, 'ship_state' | 'ship_country'>, state: string, country: string): boolean {
  return countryCode(order.ship_country) === countryCode(country) && (stateCode(order.ship_state) ?? '') === (stateCode(state) ?? '');
}
export function addressLocked(o: AddressCorrectionOrder): boolean {
  return o.payment_status !== 'paid' || o.status !== 'pending' || !!(o.tracking_number || o.label_transaction_id || o.label_url || o.label_purchased_at || o.label_purchase_started_at || o.envelope_mailed_at || o.shipped_at);
}

/** Who may correct, whether the order is still open for it, and whether the tax region stays the same. */
export function addressCorrectionProblem(order: AddressCorrectionOrder, buyerId: string, state: string, country: string): string | null {
  if (order.buyer_id !== buyerId) return ADDRESS_CORRECTION_MESSAGES.not_found;
  if (addressLocked(order)) return ADDRESS_CORRECTION_MESSAGES.locked;
  if (!sameTaxRegion(order, state, country)) return ADDRESS_CORRECTION_MESSAGES.region;
  return null;
}

export type CorrectionInput = { orderId: string; name: string; street: string; city: string; state: string; zip: string; country: string };
export type CorrectedAddress = { ship_name: string; ship_address: string; ship_city: string; ship_state: string; ship_zip: string; ship_country: string };
export type CorrectionDeps = {
  loadOrder(orderId: string): Promise<AddressCorrectionOrder | null>;
  /** The carrier's answer; null or a throw means it could not be asked. */
  validate(a: CorrectedAddress): Promise<{ is_valid: boolean } | null>;
  /** Tax for the same paid amounts at the new address. Never charges; a throw means it could not be confirmed. */
  quoteTax(p: { itemCents: number; shippingCents: number; address: CorrectedAddress }): Promise<{ taxCents: number; jurisdiction: string | null }>;
  /** Protected record of the previous and new address, written before the change. False stops the change. */
  audit(entry: { orderId: string; buyerId: string; previous: Partial<CorrectedAddress>; next: CorrectedAddress; taxChecked: boolean; at: string }): Promise<boolean>;
  /** Saves only while the order is still exactly as it was read and no postage has started. */
  save(orderId: string, buyerId: string, read: AddressCorrectionOrder, next: CorrectedAddress, at: string): Promise<'saved' | 'changed' | 'error'>;
  /** Shipping-history mark (no address data), written before the change so a label bought from earlier rates is refused. Null stops the change. */
  mark(orderId: string, at: string): Promise<string | null>;
  /** After the change: the mark is dated to the moment the change was saved, or removed when nothing was saved. */
  settleMark(markId: string, saved: boolean): Promise<void>;
  now(): string;
};
export type CorrectionResult = { ok: true; validatedAt: string | null; unchanged: boolean } | { ok: false; code: AddressCorrectionCode; message: string };

const refuse = (code: AddressCorrectionCode): CorrectionResult => ({ ok: false, code, message: ADDRESS_CORRECTION_MESSAGES[code] });
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);

export async function correctOrderAddress(deps: CorrectionDeps, buyerId: string, input: CorrectionInput): Promise<CorrectionResult> {
  const order = await deps.loadOrder(input.orderId);
  // Another member's order answers exactly like a missing one.
  if (!order || order.buyer_id !== buyerId) return refuse('not_found');
  if (addressLocked(order)) return refuse('locked');
  const country = countryCode(input.country);
  if (countryCode(order.ship_country) !== country) return refuse('region');
  let state = t(input.state).toUpperCase(), zip = t(input.zip);
  if (country === 'US') {
    state = stateCode(input.state) ?? '';
    if (!US_STATE_CODE_SET.has(state)) return refuse('state');
    const z = normalizeUsZip(input.zip);
    if (!z) return refuse('zip');
    zip = z;
  }
  if (!sameTaxRegion(order, state, country)) return refuse('region');
  const next: CorrectedAddress = { ship_name: t(input.name), ship_address: t(input.street), ship_city: t(input.city), ship_state: state, ship_zip: zip, ship_country: country };
  const placeChanged = !same(order.ship_address, next.ship_address) || !same(order.ship_city, next.ship_city) || !same(order.ship_zip, next.ship_zip);
  if (!placeChanged && same(order.ship_name, next.ship_name)) return { ok: true, validatedAt: null, unchanged: true };

  let checked: { is_valid: boolean } | null = null;
  try { checked = await deps.validate(next); } catch { checked = null; }
  if (!checked) return refuse('carrier_unavailable');
  if (!checked.is_valid) return refuse('carrier_invalid');

  // A delivery service the buyer paid for was priced for the original destination; standard shipping is not priced by destination.
  if (order.delivery_choice && t(order.ship_zip).slice(0, 5) !== zip.slice(0, 5)) return refuse('shipping_different');

  // The same state does not mean the same tax: county, city and district tax follow the street address.
  if (placeChanged) {
    const shippingCents = Math.max(0, cents(order.shipping_amount));
    const totalCents = order.taxable_subtotal_cents ?? cents(order.amount);
    let quote: { taxCents: number; jurisdiction: string | null };
    try { quote = await deps.quoteTax({ itemCents: Math.max(0, totalCents - shippingCents), shippingCents, address: next }); } catch { return refuse('tax_unavailable'); }
    if (quote.taxCents !== (order.tax_cents ?? 0)) return refuse('tax_different');
    if (order.tax_jurisdiction && quote.jurisdiction && !same(order.tax_jurisdiction, quote.jurisdiction)) return refuse('tax_different');
  }

  const at = deps.now();
  const previous = { ship_name: order.ship_name ?? '', ship_address: order.ship_address ?? '', ship_city: order.ship_city ?? '', ship_state: order.ship_state ?? '', ship_zip: order.ship_zip ?? '', ship_country: order.ship_country ?? '' };
  if (!(await deps.audit({ orderId: input.orderId, buyerId, previous, next, taxChecked: placeChanged, at }).catch(() => false))) return refuse('save_failed');
  const markId = await deps.mark(input.orderId, at).catch(() => null);
  if (!markId) return refuse('save_failed');
  const saved = await deps.save(input.orderId, buyerId, order, next, at).catch(() => 'error' as const);
  await deps.settleMark(markId, saved === 'saved').catch(() => undefined);
  if (saved === 'error') return refuse('save_failed');
  if (saved === 'changed') {
    const now = await deps.loadOrder(input.orderId).catch(() => null);
    return refuse(!now || addressLocked(now) ? 'locked' : 'concurrent');
  }
  return { ok: true, validatedAt: at, unchanged: false };
}
