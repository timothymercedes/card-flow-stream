/**
 * Retry key for a seller withdrawal request. Repeating the same request (a double press, a retry after a dropped
 * connection) sends the same key, so the database returns the one withdrawal instead of creating a second.
 * A new key is issued after `settleWithdrawalKey` (the request was answered) or once the key is ten minutes old.
 */
const KEEP_MS = 10 * 60 * 1000;
const held = new Map<number, { key: string; at: number }>();

export function withdrawalRetryKey(amountCents: number, now = Date.now(), make: () => string = () => crypto.randomUUID()): string {
  const h = held.get(amountCents);
  if (h && now - h.at < KEEP_MS) return h.key;
  const key = make();
  held.set(amountCents, { key, at: now });
  return key;
}

/** Call when the server has answered (accepted or refused): the next request for that amount is a new one. */
export function settleWithdrawalKey(amountCents: number): void {
  held.delete(amountCents);
}

/** True when a failure came from the network rather than from the server's answer, so the key must be kept for the retry. */
export function isUnansweredFailure(error: unknown): boolean {
  const m = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch|networkerror|load failed|timed? ?out|aborted/i.test(m);
}
