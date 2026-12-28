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