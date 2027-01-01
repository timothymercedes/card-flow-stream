/**
 * The delivery-address counter on an order (orders.ship_address_revision, kept by the database whenever any address
 * field changes). A label quote carries the counter it was priced for, and the postage claim succeeds only while the
 * order still has that counter, so a label can never be bought for an address the buyer has since corrected.
 * Until the database carries the counter, every helper answers null and the earlier checks remain in force.
 */
export function orderQuoteReference(orderId: string, revision: number | null | undefined): string {
  return revision == null ? `order:${orderId}` : `order:${orderId}:r${revision}`;
}

/** Whether a carrier quote belongs to this order, and the address counter it was priced for (null on quotes made without one). */
export function quoteReferenceFor(reference: string | null | undefined, orderId: string): { ok: boolean; revision: number | null } {
  const ref = String(reference ?? "");
  if (ref === `order:${orderId}`) return { ok: true, revision: null };
  const m = /^order:([0-9a-fA-F-]+):r(\d{1,9})$/.exec(ref);
  return m && m[1] === orderId ? { ok: true, revision: Number(m[2]) } : { ok: false, revision: null };
}

/** The counter the claim must match: the quote's own when it carries one, else the one read before the order was read. */
export function claimRevision(quoted: number | null | undefined, readBeforeOrder: number | null | undefined): number | null {
  return quoted ?? readBeforeOrder ?? null;
}

/** True when the address is known to have changed since the quote. Unknown on either side is not a known change. */
export function addressMovedSinceQuote(quoted: number | null | undefined, current: number | null | undefined): boolean {
  return quoted != null && current != null && quoted !== current;
}

export const ADDRESS_MOVED_LABEL = "The buyer updated the delivery address. Refresh rates and try again.";
export const ADDRESS_MOVED_ENVELOPE = "The buyer updated the delivery address. Prepare this envelope again. Nothing was bought.";
