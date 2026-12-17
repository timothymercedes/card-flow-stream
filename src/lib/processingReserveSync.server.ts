// Processing Reserve: records settled payments in the Owner's reserve record book (approved Dec 17 2026, accounting only).
// It runs AFTER settlement, from orders already marked paid and from what Stripe itself reports for the charge, so it can
// never delay, change or refuse a payment, and every settlement path (Marketplace, Live, combined Smart Checkout) is
// covered the same way. It moves no money, changes no order, fee or payout. Real and test payments are told apart by
// Stripe's own answer for the charge, never by a setting. Every line has a fixed key, so repeats record nothing new.
import { reserveLinesForPayment, type ReserveLine } from "./processingReserveAllocation";

export type ReserveOrder = { id: string; stripe_payment_intent_id: string | null; stripe_charge_id: string | null; buyer_processing_fee_cents: number | null; refunded_at?: string | null; refunded_amount?: number | null };
export type ReserveCharge = {
  id: string; livemode: boolean; succeeded: boolean; amountCents: number; paymentIntentId: string | null;
  /** Stripe's own fee, or null while Stripe has not settled the charge yet. */
  feeCents: number | null; balanceTransactionId: string | null; availableOn: number | null;
  refunds: { id: string; amountCents: number }[];
};
export type ReserveSyncDeps = {
  orders(sinceIso: string, limit: number): Promise<ReserveOrder[]>;
  /** null when the charge cannot be read (for example a real charge asked of the test account). */
  charge(chargeId: string): Promise<ReserveCharge | null>;
  /** true when a new line was written, false when it was already there. */
  record(line: ReserveLine, orderId: string): Promise<boolean>;
  /** Optional: of these payments, the ones whose collected line and Stripe fee line are both already in the record book. */
  settled?(paymentIntentIds: string[]): Promise<Set<string>>;
};
export type ReserveSyncResult = { payments: number; added: number; alreadyRecorded: number; waiting: number; unreadable: number; complete: number };

const cents = (v: unknown) => { const n = Math.round(Number(v ?? 0)); return Number.isFinite(n) && n > 0 ? n : 0; };

export async function syncProcessingReserve(deps: ReserveSyncDeps, opts: { sinceDays: number; limit: number; now?: number }): Promise<ReserveSyncResult> {
  const since = new Date((opts.now ?? Date.now()) - opts.sinceDays * 86_400_000).toISOString();
  const byPayment = new Map<string, ReserveOrder[]>();
  for (const o of await deps.orders(since, opts.limit)) {
    if (!o.stripe_payment_intent_id || !o.stripe_charge_id) continue;
    byPayment.set(o.stripe_payment_intent_id, [...(byPayment.get(o.stripe_payment_intent_id) ?? []), o]);
  }
  const out: ReserveSyncResult = { payments: 0, added: 0, alreadyRecorded: 0, waiting: 0, unreadable: 0, complete: 0 };
  // With many payments, asking Stripe again about each one every day would make the run slow. A payment already fully
  // recorded and never refunded has nothing left to add, so Stripe is not asked about it. If the record book cannot be
  // read, every payment is checked the long way.
  let settled = new Set<string>();
  try { settled = deps.settled ? await deps.settled([...byPayment.keys()]) : settled; } catch { settled = new Set(); }
  for (const [paymentIntentId, group] of byPayment) {
    const collected = group.reduce((sum, o) => sum + cents(o.buyer_processing_fee_cents), 0);
    // Payments where the seller or the company bears processing are outside the reserve.
    if (collected <= 0) continue;
    const first = group[0]; if (!first?.stripe_charge_id) continue;
    out.payments += 1;
    if (settled.has(paymentIntentId) && group.every((o) => !o.refunded_at && !(Number(o.refunded_amount ?? 0) > 0))) { out.complete += 1; continue; }
    let charge: ReserveCharge | null = null;
    try { charge = await deps.charge(first.stripe_charge_id); } catch { charge = null; }
    // The charge must be the one Stripe holds for this very payment; otherwise nothing is recorded.
    if (!charge || charge.paymentIntentId !== paymentIntentId) { out.unreadable += 1; continue; }
    if (!charge.succeeded || charge.feeCents == null || !charge.balanceTransactionId) { out.waiting += 1; continue; }
    const total = cents(charge.amountCents);
    const lines = reserveLinesForPayment({
      environment: charge.livemode ? "live" : "sandbox", paymentIntentId,
      orders: group.map((o) => ({ orderId: o.id, buyerProcessingCents: cents(o.buyer_processing_fee_cents) })),
      stripeFee: { cents: cents(charge.feeCents), chargeId: charge.id, balanceTransactionId: charge.balanceTransactionId, ...(charge.availableOn ? { availableOn: new Date(charge.availableOn * 1000).toISOString() } : {}) },
      // A refund gives back the same share of the buyer-paid processing as the share of the payment it returns.
      refunds: total > 0 ? charge.refunds.map((r) => ({ refundId: r.id, buyerProcessingCents: Math.round(collected * Math.min(cents(r.amountCents), total) / total) })) : [],
    });
    for (const line of lines) {
      if (await deps.record(line, first.id)) out.added += 1; else out.alreadyRecorded += 1;
    }
  }
  return out;
}

/** The real connections: paid orders from the database and charges from this environment's own Stripe account. */
export async function reserveSyncDeps(): Promise<ReserveSyncDeps> {
  const [{ supabaseAdmin }, { getStripe }, { stripeFeeCents }] = await Promise.all([import("@/integrations/supabase/client.server"), import("./paymentClients.server"), import("./stripeFeeCheck")]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const stripe = getStripe();
  return {
    async orders(sinceIso, limit) {
      const columns = "id,stripe_payment_intent_id,stripe_charge_id,buyer_processing_fee_cents,refunded_at,refunded_amount", since = `${sinceIso.slice(0, 19)}Z`;
      const paid = await db.from("orders").select(columns).not("stripe_charge_id", "is", null).gt("buyer_processing_fee_cents", 0).gte("paid_at", since)
        .order("paid_at", { ascending: false }).order("id", { ascending: true }).limit(limit);
      if (paid.error) throw new Error(paid.error.message);
      // Refunded in the window, however long ago the payment was. Read apart from the paid list and to the end, so a
      // busy week can never push a late refund off the list.
      const refunded: ReserveOrder[] = [];
      for (let from = 0; from < 5000; from += 1000) {
        const page = await db.from("orders").select(columns).not("stripe_charge_id", "is", null).not("stripe_payment_intent_id", "is", null).not("paid_at", "is", null).gte("refunded_at", since)
          .order("id", { ascending: true }).range(from, from + 999);
        if (page.error) throw new Error(page.error.message);
        refunded.push(...((page.data ?? []) as ReserveOrder[]));
        if ((page.data ?? []).length < 1000) break;
      }
      // A refund is shared out over the whole payment, so every order of a refunded payment is read, not only the refunded one.
      const intents = [...new Set(refunded.map((o) => o.stripe_payment_intent_id).filter((x): x is string => !!x))], whole: ReserveOrder[] = [];
      for (let i = 0; i < intents.length; i += 100) {
        const all = await db.from("orders").select(columns).not("stripe_charge_id", "is", null).not("paid_at", "is", null).in("stripe_payment_intent_id", intents.slice(i, i + 100)).order("id", { ascending: true }).limit(1000);
        if (all.error) throw new Error(all.error.message);
        whole.push(...((all.data ?? []) as ReserveOrder[]));
      }
      const byId = new Map<string, ReserveOrder>();
      for (const o of [...((paid.data ?? []) as ReserveOrder[]), ...refunded, ...whole]) byId.set(o.id, o);
      return [...byId.values()];
    },
    async charge(chargeId) {
      const c = await stripe.charges.retrieve(chargeId, { expand: ["balance_transaction"] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bt = c.balance_transaction as any;
      const refunds = Number(c.amount_refunded || 0) > 0 ? (await stripe.refunds.list({ charge: c.id, limit: 100 })).data.filter((r) => r.status === "succeeded").map((r) => ({ id: r.id, amountCents: Number(r.amount || 0) })) : [];
      return {
        id: c.id, livemode: c.livemode === true, succeeded: c.status === "succeeded", amountCents: Number(c.amount || 0),
        paymentIntentId: typeof c.payment_intent === "string" ? c.payment_intent : c.payment_intent?.id ?? null,
        feeCents: stripeFeeCents(bt), balanceTransactionId: bt && typeof bt === "object" ? String(bt.id) : null,
        availableOn: bt && typeof bt === "object" && Number.isFinite(Number(bt.available_on)) ? Number(bt.available_on) : null, refunds,
      };
    },
    async settled(paymentIntentIds) {
      const kinds = new Map<string, Set<string>>();
      for (let i = 0; i < paymentIntentIds.length; i += 100) {
        const { data, error } = await db.from("processing_reserve_ledger").select("stripe_payment_intent_id,entry_kind").in("stripe_payment_intent_id", paymentIntentIds.slice(i, i + 100)).in("entry_kind", ["collected", "expense"]).limit(1000);
        if (error) throw new Error(error.message);
        for (const r of data ?? []) kinds.set(r.stripe_payment_intent_id, (kinds.get(r.stripe_payment_intent_id) ?? new Set()).add(r.entry_kind));
      }
      return new Set([...kinds].filter(([, k]) => k.has("collected") && k.has("expense")).map(([id]) => id));
    },
    async record(line, orderId) {
      const { data, error } = await db.rpc("processing_reserve_record", {
        _environment: line.environment, _kind: line.kind, _amount_cents: line.amountCents, _entry_key: line.entryKey.slice(line.kind.length + 1), _order_id: orderId,
        _payment_intent: line.paymentIntentId, _charge: line.chargeId ?? null, _balance_transaction: line.balanceTransactionId ?? null, _available_at: line.availableAt ?? null, _note: null,
      });
      if (error) throw new Error(error.message);
      return data === true;
    },
  };
}
