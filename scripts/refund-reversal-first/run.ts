// Reverse-first refunds against the owner's Stripe account in TEST mode only. Fake money.
// getTestStripe refuses anything but a test key; every object is checked to be non-live.
import { getTestStripe } from "../../src/lib/stripe.server";
import { transferIdempotencyKey } from "../../src/lib/sellerTransfers";
import { reserveProtected } from "../../src/lib/refundOrder";
import { memoryRefundCaseStore, refundWithReversalFirst, type RefundCase, type RefundStripe } from "../../src/lib/refundOrder.server";

const s = getTestStripe();
const rs = s as unknown as RefundStripe;
const store = memoryRefundCaseStore();
const run = Date.now().toString(36);
const results: { name: string; ok: boolean; detail: string }[] = [];
const test = (o: { livemode?: boolean | null }) => { if (o.livemode !== false) throw new Error("ABORT: non-test object"); };
async function step(name: string, fn: () => Promise<string>) {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log(`PASS ${name} — ${detail}`); }
  catch (e) { const m = (e as Error).message.slice(0, 300); results.push({ name, ok: false, detail: m }); console.log(`FAIL ${name} — ${m}`); }
}
const must = (cond: boolean, msg: string) => { if (!cond) throw new Error(msg); };
const order = (c: RefundCase) => c.events.map((e) => e.type).filter((t) => ["reversal_created", "reversal_confirmed", "refund_confirmed", "reversal_failed", "seller_debt_recorded"].includes(t)).filter((t, i, all) => t !== all[i - 1]).join(" > ");

async function main() {
  const platform = await s.accounts.retrieve();
  if (platform.id !== "acct_1TTpKjEFKvOVcKUh") throw new Error("ABORT: not the expected account");
  const bal0 = await s.balance.retrieve(); test(bal0);

  const charge = async (amount: number, label: string) => {
    const pi = await s.paymentIntents.create({ amount, currency: "usd", payment_method: "pm_card_bypassPending", payment_method_types: ["card"], confirm: true,
      transfer_group: `rrf_${run}_${label}`, description: `Refund-order test ${label}`, metadata: { purpose: "refund_order_test" } }, { idempotencyKey: `rrf:pi:${run}:${label}` });
    test(pi); must(pi.status === "succeeded", `charge ${pi.status}`);
    return { pi, ch: await s.charges.retrieve(pi.latest_charge as string) };
  };
  // Refunds never return card fees, so a test platform needs a little fake float, as a real one has from its own fees.
  const avail0 = bal0.available.find((b) => b.currency === "usd")?.amount ?? 0;
  if (avail0 < 20000) { await charge(30000, "float"); console.log(`platform test float added (available was ${avail0})`); }

  let seller = "";
  await step("test seller account with transfers active", async () => {
    const a = await s.accounts.create({ type: "custom", country: "US", email: `rrf-${run}@example.com`, business_type: "individual",
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      business_profile: { mcc: "5945", url: "https://pullbidlive.com", product_description: "Refund-order test seller" },
      individual: { first_name: "Test", last_name: "Seller", email: `rrf-${run}@example.com`, phone: "0000000000", ssn_last_4: "0000", dob: { day: 1, month: 1, year: 1901 },
        address: { line1: "address_full_match", city: "Schenectady", state: "NY", postal_code: "12345", country: "US" } },
      external_account: "btok_us_verified", tos_acceptance: { date: Math.floor(Date.now() / 1000), ip: "8.8.8.8" },
      metadata: { seller_id: `rrf-${run}`, purpose: "refund_order_test" } });
    seller = a.id;
    let cap = a.capabilities?.transfers;
    for (let i = 0; i < 12 && cap !== "active"; i++) { await new Promise((r) => setTimeout(r, 1500)); cap = (await s.accounts.retrieve(seller)).capabilities?.transfers; }
    must(cap === "active", `transfers capability is ${cap}`);
    return `${seller} transfers=active`;
  });
  if (!seller) return finish();
  const release = async (c: { pi: { transfer_group: string | null }; ch: { id: string } }, label: string, amount: number) => {
    const t = await s.transfers.create({ amount, currency: "usd", destination: seller, source_transaction: c.ch.id, transfer_group: c.pi.transfer_group!, metadata: { purpose: "refund_order_test" } },
      { idempotencyKey: transferIdempotencyKey("sandbox", `rrf-${run}-${label}`) });
    test(t); return t;
  };
  const state = async (c: { pi: { transfer_group: string | null }; ch: { id: string } }) => {
    const ts = (await s.transfers.list({ transfer_group: c.pi.transfer_group!, limit: 100 })).data;
    const ch = await s.charges.retrieve(c.ch.id);
    return { count: ts.length, sent: ts.reduce((n, t) => n + t.amount, 0), reversed: ts.reduce((n, t) => n + t.amount_reversed, 0), refunded: ch.amount_refunded, refunds: (await s.refunds.list({ charge: c.ch.id, limit: 100 })).data.length };
  };
  const common = { environment: "sandbox" as const, sellerId: `rrf-${run}`, sellerAccountId: seller };

  // Order A: $100.00, seller earnings $95.00, released $9.50 then $19.00 (= $28.50).
  const A = await charge(10000, "A");
  await release(A, "A10", 950); await release(A, "A30", 1900);
  const a = { ...common, orderId: `A-${run}`, paymentIntentId: A.pi.id, sellerNetCents: 9500 };

  await step("5% reserve: released money is within 95% and the reserve stays with the platform", async () => {
    const st = await state(A);
    must(reserveProtected(9500, st.sent), `released ${st.sent}`);
    return `released ${st.sent} of 9500 earnings; reserve 475 never sent`;
  });
  await step("partial refund ($40): seller share reversed and confirmed before the buyer refund", async () => {
    const c = await refundWithReversalFirst(rs, store, { ...a, caseKey: `A1-${run}`, refundCents: 4000 });
    const st = await state(A);
    must(c.status === "refunded" && st.reversed === 1140 && st.refunded === 4000, `${c.status} reversed=${st.reversed} refunded=${st.refunded}`);
    must(order(c) === "reversal_created > reversal_confirmed > refund_confirmed", order(c));
    return `reversed 1140 (40% of 2850), then refund ${c.refundId} 4000; order: ${order(c)}`;
  });
  await step("retry of the same refund: nothing reversed or refunded twice", async () => {
    const c = await refundWithReversalFirst(rs, store, { ...a, caseKey: `A1-${run}`, refundCents: 4000 });
    const lost = await refundWithReversalFirst(rs, memoryRefundCaseStore(), { ...a, caseKey: `A1-${run}`, refundCents: 4000 });
    const st = await state(A);
    must(c.status === "refunded" && lost.status === "refunded" && st.reversed === 1140 && st.refunded === 4000 && st.refunds === 1, `reversed=${st.reversed} refunded=${st.refunded} refunds=${st.refunds}`);
    return `two retries (one with the saved case lost): still reversed 1140, refunded 4000, 1 refund`;
  });
  await step("two retries at the same moment: one reversal, one refund", async () => {
    const k = `A2-${run}`;
    const [x, y] = await Promise.allSettled([refundWithReversalFirst(rs, memoryRefundCaseStore(), { ...a, caseKey: k, refundCents: 3000 }), refundWithReversalFirst(rs, memoryRefundCaseStore(), { ...a, caseKey: k, refundCents: 3000 })]);
    const settled = await refundWithReversalFirst(rs, store, { ...a, caseKey: k, refundCents: 3000 });
    const st = await state(A);
    must(settled.status === "refunded" && st.reversed === 1995 && st.refunded === 7000 && st.refunds === 2, `reversed=${st.reversed} refunded=${st.refunded} refunds=${st.refunds} (${x.status}/${y.status})`);
    return `second partial refund $30 run twice at once (${x.status}/${y.status}): reversed total 1995 (70% of 2850), refunded 7000, 2 refunds`;
  });
  await step("full refund of the rest: every released cent comes back first", async () => {
    const c = await refundWithReversalFirst(rs, store, { ...a, caseKey: `A3-${run}` });
    const st = await state(A);
    must(c.status === "refunded" && st.reversed === 2850 && st.refunded === 10000, `reversed=${st.reversed} refunded=${st.refunded}`);
    return `reversed total 2850 of 2850, charge refunded 10000; order: ${order(c)}`;
  });
  await step("refund beyond the charge is refused and changes nothing", async () => {
    let msg = ""; try { await refundWithReversalFirst(rs, store, { ...a, caseKey: `A4-${run}`, refundCents: 100 }); } catch (e) { msg = (e as Error).message; }
    const st = await state(A);
    must(!!msg && st.reversed === 2850 && st.refunded === 10000 && st.refunds === 3, `msg=${msg} refunds=${st.refunds}`);
    return `refused: ${msg}`;
  });
  await step("refunds never send money to the seller (transfer count unchanged)", async () => {
    const st = await state(A); must(st.count === 2 && st.sent === 2850, `transfers=${st.count} sent=${st.sent}`);
    return `still 2 transfers totalling 2850; reserve untouched`;
  });

  // Order B: refund before any release.
  await step("refund before any release needs no seller money", async () => {
    const B = await charge(2500, "B");
    const c = await refundWithReversalFirst(rs, store, { ...common, orderId: `B-${run}`, paymentIntentId: B.pi.id, caseKey: `B1-${run}`, sellerNetCents: 2375 });
    must(c.status === "refunded" && c.reversedCents === 0, c.status);
    return `refund ${c.refundId} 2500; reversals: 0`;
  });

  // Order C: $60.00, earnings $57.00, 95% released ($54.15), then the seller withdraws everything.
  const C = await charge(6000, "C");
  await release(C, "C95", 5415);
  let drained = "";
  await step("seller withdraws the whole balance to the bank (test payout)", async () => {
    const bal = await s.balance.retrieve({}, { stripeAccount: seller });
    const avail = bal.available.find((b) => b.currency === "usd")?.amount ?? 0;
    must(avail > 0, `seller available balance is ${avail}`);
    const p = await s.payouts.create({ amount: avail, currency: "usd" }, { stripeAccount: seller }); test(p);
    drained = `withdrew ${p.amount} (${p.status})`;
    const after = await s.balance.retrieve({}, { stripeAccount: seller });
    return `${drained}; seller available now ${after.available.map((b) => b.amount)}`;
  });
  const cIn = { ...common, orderId: `C-${run}`, paymentIntentId: C.pi.id, caseKey: `C1-${run}`, sellerNetCents: 5700 };
  let cCase: RefundCase | undefined;
  await step("seller with no balance: outcome of the reverse-first refund", async () => {
    cCase = await refundWithReversalFirst(rs, store, cIn);
    const st = await state(C); const sb = await s.balance.retrieve({}, { stripeAccount: seller });
    const sellerBal = `seller balance available=${sb.available.map((b) => b.amount)} pending=${sb.pending.map((b) => b.amount)}`;
    if (cCase.status === "pending_seller_recovery") {
      must(st.refunded === 0 && st.refunds === 0 && cCase.needsAdminReview && cCase.sellerDebtCents === 5415 - st.reversed, `refunded=${st.refunded} debt=${cCase.sellerDebtCents}`);
      return `Stripe REFUSED the reversal; buyer NOT refunded (pending), debt ${cCase.sellerDebtCents} recorded, staff review flagged; ${sellerBal}; order: ${order(cCase)}`;
    }
    must(cCase.status === "refunded" && st.reversed === 5415 && st.refunded === 6000, `${cCase.status} reversed=${st.reversed} refunded=${st.refunded}`);
    must(cCase.sellerNegativeBalanceCents === 5415 && cCase.needsAdminReview, `shortfall ${cCase.sellerNegativeBalanceCents} review=${cCase.needsAdminReview}`);
    return `Stripe ACCEPTED the reversal (seller balance goes negative at Stripe); reversed 5415 then refunded 6000; shortfall ${cCase.sellerNegativeBalanceCents} recorded and flagged for staff; ${sellerBal}; order: ${order(cCase)}`;
  });
  await step("retry of the no-balance case never duplicates anything", async () => {
    const before = await state(C);
    const again = await refundWithReversalFirst(rs, store, cIn);
    const st = await state(C);
    must(again.status === cCase?.status && st.reversed === before.reversed && st.refunded === before.refunded && st.refunds === before.refunds, `${again.status} reversed=${st.reversed} refunded=${st.refunded}`);
    return `status still ${again.status}; reversed ${st.reversed}, refunded ${st.refunded}, refunds ${st.refunds}`;
  });
  return finish(seller);
}
async function finish(seller = "") {
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Test seller: ${seller || "none"}`);
  await Bun.write(new URL("./last-run.json", import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), livemode: false, seller, results, cases: store.all() }, null, 2));
  if (failed) process.exit(1);
}
main().catch((e) => { console.error("run failed:", (e as Error)?.message); process.exit(1); });
