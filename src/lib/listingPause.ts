/**
 * Seller agreement pause (Owner decision, Dec 18 2026): until a seller accepts the updated agreements, new purchases,
 * bids and offers on their Marketplace listings are refused by the database (release-candidates/seller-agreement-1-1).
 * The listing stays visible and unchanged; this only decides what the page offers. The database is the real check.
 */
export const SALES_PAUSE_REFUSAL = "This seller is updating their selling agreement. New purchases, bids and offers on this item are paused for now.";

/** The database answers true only for a paused listing; no answer, an error or anything else means "not paused". */
export function salesPausedAnswer(result: { data?: unknown; error?: unknown } | null | undefined): boolean {
  return !!result && !result.error && result.data === true;
}

export function isSalesPauseRefusal(message: string | null | undefined): boolean {
  return !!message && message.includes("updating their selling agreement");
}

/** While paused the page offers no new purchase, bid or offer; a trade proposal, viewing and everything else stay as they were. */
export function withSalesPause<T extends { buyOpen: boolean; bidOpen: boolean; offerOpen: boolean }>(methods: T, paused: boolean): T {
  return paused ? { ...methods, buyOpen: false, bidOpen: false, offerOpen: false } : methods;
}
