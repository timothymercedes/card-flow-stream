/** Read all of one seller's monetary restrictions without retaining a growing history in worker memory. */
export async function readPayoutAmountTotal(make: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown; count?: number | null }>, column: string): Promise<number> {
  let offset = 0, total = 0;
  for (;;) {
    const result = await make(offset, offset + 199);
    if (result.error) throw new Error("Withdrawal restrictions could not be read. Please try again.");
    if (!result.data) throw new Error("Withdrawal restrictions are unavailable. Please try again.");
    for (const row of result.data) {
      if (!row || typeof row !== "object" || !(column in row)) throw new Error("A withdrawal amount needs review. No funds were changed.");
      const value = (row as Record<string, unknown>)[column];
      const cents = value == null ? 0 : Number(value);
      if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("A withdrawal amount needs review. No funds were changed.");
      total += cents;
      if (!Number.isSafeInteger(total)) throw new Error("The withdrawal total needs review. No funds were changed.");
    }
    offset += result.data.length;
    if (!result.data.length || (result.count != null && offset >= result.count)) return total;
  }
}

type LockRow = { order_id?: unknown; amount_cents?: unknown };
type LockOrder = { id?: unknown; payment_status?: unknown; refunded_amount?: unknown };

/**
 * A lock can only take away money that is counted. The withdrawable figure already leaves out every order that is not
 * paid or has any refund on it, so a lock left on such an order (or on an order that no longer exists) holds nothing
 * and subtracting it would take the same money away twice, from the seller's other sales.
 */
export function countedLockCents(locks: readonly LockRow[], orders: readonly LockOrder[]): number {
  const counted = new Set(orders.filter((o) => o.payment_status === "paid" && Number(o.refunded_amount ?? 0) === 0).map((o) => String(o.id)));
  let total = 0;
  for (const lock of locks) {
    const cents = lock.amount_cents == null ? 0 : Number(lock.amount_cents);
    if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("A withdrawal amount needs review. No funds were changed.");
    if (counted.has(String(lock.order_id))) total += cents;
    if (!Number.isSafeInteger(total)) throw new Error("The withdrawal total needs review. No funds were changed.");
  }
  return total;
}

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>;
/** Every open lock of one seller, a page at a time, each page checked against its own orders. A failed read is never a zero. */
export async function readCountedLockCents(
  locksPage: (from: number, to: number) => Page<LockRow>,
  ordersFor: (ids: string[]) => PromiseLike<{ data: LockOrder[] | null; error: unknown }>,
): Promise<number> {
  let offset = 0, total = 0;
  for (;;) {
    const page = await locksPage(offset, offset + 199);
    if (page.error || !page.data) throw new Error("Withdrawal restrictions could not be read. Please try again.");
    if (page.data.length) {
      const ids = [...new Set(page.data.map((l) => String(l.order_id)))];
      const orders = await ordersFor(ids);
      if (orders.error || !orders.data) throw new Error("Withdrawal restrictions could not be read. Please try again.");
      total += countedLockCents(page.data, orders.data);
      if (!Number.isSafeInteger(total)) throw new Error("The withdrawal total needs review. No funds were changed.");
    }
    offset += page.data.length;
    if (!page.data.length || (page.count != null && offset >= page.count)) return total;
  }
}
