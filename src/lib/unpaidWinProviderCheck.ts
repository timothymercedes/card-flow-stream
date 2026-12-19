/**
 * The card-processor check an unpaid Live win must pass before it may expire (Owner rule, Dec 19 2026).
 * It answers "all clear" only when the processor itself shows that nothing was paid, nothing is being processed and
 * nothing is still payable for the order. Any payment page still open is closed and any unfinished payment is
 * cancelled first, so the order can never be paid after it has expired. Every doubt answers "not clear" and the order
 * is left exactly as it is. A paid order is never touched.
 */
export type CheckSession = { id: string; status: string | null; payment_intent: string | null; orderIds: string[] };
export type ProcessorPort = {
  /** The buyer's customer records on this account. */
  customersForUser(userId: string): Promise<string[]>;
  /** Recent payment pages of one customer. `complete` is false when more exist than were read. */
  sessionsForCustomer(customerId: string): Promise<{ sessions: CheckSession[]; complete: boolean }>;
  /** Closes an open payment page; returns its state afterwards. */
  expireSession(id: string): Promise<string | null>;
  /** Payments recorded against the order itself. */
  intentsForOrder(orderId: string): Promise<string[]>;
  intentStatus(id: string): Promise<string | null>;
  /** Cancels an unfinished payment; returns its state afterwards. */
  cancelIntent(id: string): Promise<string | null>;
};
export type ClearAnswer = { ok: true } | { ok: false; code: string };

const PAID_OR_HELD = new Set(['succeeded', 'processing', 'requires_capture']);
const UNFINISHED = new Set(['requires_payment_method', 'requires_confirmation', 'requires_action']);

type Findings = { ok: true; openPages: string[]; unfinished: string[] } | { ok: false; code: string };
/** Read only: what this account knows about the order. Nothing at the processor changes here. */
async function readAccount(port: ProcessorPort, input: { buyerId: string; orderId: string; intentId: string | null }): Promise<Findings> {
  try {
    const intents = new Set<string>();
    if (input.intentId) intents.add(input.intentId);
    const openPages: string[] = [];
    for (const customer of await port.customersForUser(input.buyerId)) {
      const { sessions, complete } = await port.sessionsForCustomer(customer);
      // More payment pages than were read: one of them could belong to this order.
      if (!complete) return { ok: false, code: 'too_many_payment_pages' };
      for (const s of sessions) {
        if (!s.orderIds.includes(input.orderId)) continue;
        // A finished payment page means the buyer paid (or the payment is settling). Never expire it.
        if (s.status === 'complete') return { ok: false, code: 'checkout_completed' };
        if (s.status !== 'open' && s.status !== 'expired') return { ok: false, code: 'unknown_payment_page_state' };
        if (s.status === 'open') openPages.push(s.id);
        if (s.payment_intent) intents.add(s.payment_intent);
      }
    }
    for (const id of await port.intentsForOrder(input.orderId)) intents.add(id);
    const unfinished: string[] = [];
    for (const id of intents) {
      const status = await port.intentStatus(id);
      if (status === 'canceled') continue;
      if (status && PAID_OR_HELD.has(status)) return { ok: false, code: 'paid_or_processing' };
      if (!status || !UNFINISHED.has(status)) return { ok: false, code: 'unknown_payment_state' };
      unfinished.push(id);
    }
    return { ok: true, openPages, unfinished };
  } catch {
    return { ok: false, code: 'provider_error' };
  }
}
/** Closes what is still payable on one account, so the order can never be paid after it expires. */
async function closeAccount(port: ProcessorPort, found: { openPages: string[]; unfinished: string[] }): Promise<ClearAnswer> {
  try {
    for (const id of found.openPages) if ((await port.expireSession(id)) !== 'expired') return { ok: false, code: 'payment_page_still_open' };
    // Cancelling releases any hold and makes this payment impossible to finish later.
    for (const id of found.unfinished) if ((await port.cancelIntent(id)) !== 'canceled') return { ok: false, code: 'payment_not_cancelled' };
    return { ok: true };
  } catch {
    return { ok: false, code: 'provider_error' };
  }
}

/**
 * Every payment account the order could have been paid on is read first. Only when all of them allow the win to
 * expire is anything closed or cancelled; one doubt on any account leaves every account untouched. No account
 * means no answer.
 */
export async function allAccountsClear(ports: readonly ProcessorPort[], input: { buyerId: string; orderId: string; intentId: string | null }): Promise<ClearAnswer> {
  if (!ports.length) return { ok: false, code: 'provider_unavailable' };
  const found: { openPages: string[]; unfinished: string[] }[] = [];
  for (const port of ports) {
    const f = await readAccount(port, input);
    if (!f.ok) return f;
    found.push(f);
  }
  for (let i = 0; i < ports.length; i++) {
    const closed = await closeAccount(ports[i]!, found[i]!);
    if (!closed.ok) return closed;
  }
  return { ok: true };
}
/** One account: read, then close. */
export const processorAllClear = (port: ProcessorPort, input: { buyerId: string; orderId: string; intentId: string | null }): Promise<ClearAnswer> => allAccountsClear([port], input);
