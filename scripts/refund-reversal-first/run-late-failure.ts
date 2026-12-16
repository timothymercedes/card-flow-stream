// Refunds that Stripe accepts and later fails, against the owner's Stripe account in TEST mode only. Fake money.
// getTestStripe refuses anything but a test key. Stripe's "refund fails later" test card fails about two minutes after the refund.
import { getTestStripe } from "../../src/lib/paymentClients.server";
import { transferIdempotencyKey } from "../../src/lib/sellerTransfers";
import { memoryRefundCaseStore, refundWithReversalFirst, type RefundStripe } from "../../src/lib/refundOrder.server";
import { memoryRefundAlerts, recoverRefundCase, sweepRefundRecovery, type RecoveryResult, type RecoveryStripe, type RefundOrderBook } from "../../src/lib/refundRecovery.server";
import { refundCaseFromEvent } from "../../src/lib/refundRecovery";

const s = getTestStripe();
const rs = s as unknown as RefundStripe, rec = s as unknown as RecoveryStripe;
const store = memoryRefundCaseStore(), alerts = memoryRefundAlerts();
const run = Date.now().toString(36);
const results: { name: string; ok: boolean; detail: string }[] = [];
const book: string[] = [];
const orders: RefundOrderBook = { reopen: async (o, r) => { book.push(`reopen:${o}:${r}`); }, settle: async (o, r) => { book.push(`settle:${o}:${r}`); } };
const must = (cond: boolean, msg: string) => { if (!cond) throw new Error(msg); };
const test = (o: { livemode?: boolean | null }) => { if (o.livemode !== false) throw new Error("ABORT: non-test object"); };
async function step(name: string, fn: () => Promise<string>) {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log(`PASS ${name} — ${detail}`); }
  catch (e) { const m = (e as Error).message.slice(0, 400); results.push({ name, ok: false, detail: m }); console.log(`FAIL ${name} — ${m}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const platform = await s.accounts.retrieve();
  if (platform.id !== "acct_1TTpKjEFKvOVcKUh") throw new Error("ABORT: not the expected account");
  test(await s.balance.retrieve());
  const a = await s.accounts.create({ type: "custom", country: "US", email: `rlf-${run}@example.com`, business_type: "individual",
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    business_profile: { mcc: "5945", url: "https://pullbidlive.com", product_description: "Late refund failure test seller" },
    individual: { first_name: "Test", last_name: "Seller", email: `rlf-${run}@example.com`, phone: "0000000000", ssn_last_4: "0000", dob: { day: 1, month: 1, year: 1901 },
      address: { line1: "address_full_match", city: "Schenectady", state: "NY", postal_code: "12345", country: "US" } },
    external_account: "btok_us_verified", tos_acceptance: { date: Math.floor(Date.now() / 1000), ip: "8.8.8.8" },
    metadata: { seller_id: `rlf-${run}`, purpose: "refund_order_test" } });
  const seller = a.id;
  let cap = a.capabilities?.transfers;
  for (let i = 0; i < 12 && cap !== "active"; i++) { await sleep(1500); cap = (await s.accounts.retrieve(seller)).capabilities?.transfers; }
  must(cap === "active", `transfers capability is ${cap}`);

  const charge = async (amount: number, label: string, pm: string) => {
    const pi = await s.paymentIntents.create({ amount, currency: "usd", payment_method: pm, payment_method_types: ["card"], confirm: true,
      transfer_group: `rlf_${run}_${label}`, description: `Late refund failure test ${label}`, metadata: { purpose: "refund_order_test" } }, { idempotencyKey: `rlf:pi:${run}:${label}` });
    test(pi); must(pi.status === "succeeded", `charge ${pi.status}`);
    const ch = await s.charges.retrieve(pi.latest_charge as string);
    const t = await s.transfers.create({ amount: Math.round(amount * 0.285), currency: "usd", destination: seller, source_transaction: ch.id, transfer_group: pi.transfer_group!, metadata: { purpose: "refund_order_test" } },
      { idempotencyKey: transferIdempotencyKey("sandbox", `rlf-${run}-${label}`) });
    test(t);
    return { pi, ch, t };
  };
  const stripeState = async (c: { pi: { transfer_group: string | null }; ch: { id: string } }, caseKey: string) => {
    const ch = await s.charges.retrieve(c.ch.id);
    const refunds = (await s.refunds.list({ charge: c.ch.id, limit: 100 })).data.filter((r) => r.metadata?.["refund_case"] === caseKey);
    const transfers = (await s.transfers.list({ transfer_group: c.pi.transfer_group!, limit: 100 })).data;
    let reversals = 0; for (const t of transfers) reversals += (await s.transfers.listReversals(t.id, { limit: 100 })).data.length;
    return { refunded: ch.amount_refunded, statuses: refunds.map((r) => r.status).reverse().join(","), count: refunds.length, reversed: transfers.reduce((n, t) => n + t.amount_reversed, 0), reversals };
  };
  const ledger = async (c: { ch: { id: string }; pi: { transfer_group: string | null } }) => {
    const bt = async (id: unknown) => s.balanceTransactions.retrieve(typeof id === "string" ? id : String((id as { id: string }).id));
    const chBt = await bt((await s.charges.retrieve(c.ch.id)).balance_transaction);
    let net = chBt.net; let out = 0, back = 0;
    for (const r of (await s.refunds.list({ charge: c.ch.id, limit: 100 })).data) {
      if (r.balance_transaction) { const b = await bt(r.balance_transaction); net += b.net; out += -b.amount; }
      if (r.failure_balance_transaction) { const b = await bt(r.failure_balance_transaction); net += b.net; back += b.amount; }
    }
    for (const t of (await s.transfers.list({ transfer_group: c.pi.transfer_group!, limit: 100 })).data) {
      net += (await bt(t.balance_transaction)).net;
      for (const rv of (await s.transfers.listReversals(t.id, { limit: 100 })).data) net += (await bt(rv.balance_transaction)).net;
    }
    return { net, fee: chBt.fee, refundsOut: out, refundsReturned: back };
  };
  /** Re-reads the case every 10 s until Stripe has failed the newest refund (about two minutes). */
  const untilFailed = async (caseKey: string, staffRetry = false): Promise<{ r: RecoveryResult; waited: number }> => {
    const t0 = Date.now();
    for (let i = 0; i < 48; i++) {
      const r = await recoverRefundCase(rec, store, alerts, { caseKey, orders, ...(staffRetry ? { staffRetry } : {}) });
      if (r.refundCase.status === "refund_failed") return { r, waited: Math.round((Date.now() - t0) / 1000) };
      await sleep(10_000);
    }
    throw new Error("NOT REPRODUCED: Stripe did not fail the refund within 8 minutes");
  };

  const L = await charge(5000, "L", "pm_card_refundFail");
  const lKey = `L1-${run}`, lOrder = `L-${run}`;
  const lIn = { environment: "sandbox" as const, sellerId: `rlf-${run}`, sellerAccountId: seller, orderId: lOrder, paymentIntentId: L.pi.id, caseKey: lKey, sellerNetCents: 4750 };
  const N = await charge(3000, "N", "pm_card_bypassPending");
  const nKey = `N1-${run}`;

  await step("1 refund is accepted: seller share taken back first, case refunded, a re-read alerts nobody", async () => {
    const c = await refundWithReversalFirst(rs, store, lIn);
    const n = await refundWithReversalFirst(rs, store, { ...lIn, orderId: `N-${run}`, paymentIntentId: N.pi.id, caseKey: nKey, sellerNetCents: 2850 });
    const r = await recoverRefundCase(rec, store, alerts, { caseKey: lKey, orders });
    const st = await stripeState(L, lKey);
    must(c.status === "refunded" && n.status === "refunded" && r.action === "confirmed" && alerts.all().length === 0 && st.reversed === 1425 && st.refunded === 5000, `${c.status}/${n.status}/${r.action} alerts=${alerts.all().length} reversed=${st.reversed}`);
    return `Stripe said "${st.statuses}"; seller share 1425 reversed; buyer refund 5000; next re-read ${r.refundCase.nextCheckAt}`;
  });

  let firstFailed = "";
  await step("2 Stripe fails the refund later: case no longer refunded, staff alerted once, order reopened, seller share kept, nothing re-sent", async () => {
    const { r, waited } = await untilFailed(lKey);
    firstFailed = r.refundCase.refundId ?? "";
    const st = await stripeState(L, lKey);
    const kinds = alerts.all().map((x) => x.kind).join(",");
    must(r.action === "manual" && r.refundCase.needsAdminReview && r.refundCase.manualRefundRequired === true, `${r.action} review=${r.refundCase.needsAdminReview}`);
    must(r.buyerRefundedCents === 0 && r.buyerStillOwedCents === 5000 && r.sellerShareRecoveredCents === 1425, `buyer ${r.buyerRefundedCents}/${r.buyerStillOwedCents} seller ${r.sellerShareRecoveredCents}`);
    must(st.refunded === 0 && st.count === 1 && st.reversed === 1425 && st.reversals === 1, `stripe refunded=${st.refunded} refunds=${st.count} reversed=${st.reversed} reversals=${st.reversals}`);
    must(kinds === "refund_failed_later,manual_refund_required" && book.join() === `reopen:${lOrder}:${firstFailed}`, `alerts ${kinds}; book ${book.join()}`);
    return `failed after ~${waited}s (${(await s.refunds.retrieve(firstFailed)).failure_reason}); buyer received 0, still owed 5000; seller share 1425 stays with the platform (1 reversal); alerts: ${kinds}; order reopened once`;
  });

  await step("3 repeated checks and a second press of Refund change nothing: no second alert, refund or reversal", async () => {
    await recoverRefundCase(rec, store, alerts, { caseKey: lKey, orders });
    const pressed = await refundWithReversalFirst(rs, store, lIn);
    const sweep = await sweepRefundRecovery({ stripeFor: (env) => (env === "sandbox" ? rec : null), store, alerts, orders, queue: { due: async () => [lKey, nKey] } });
    const st = await stripeState(L, lKey);
    must(pressed.status === "refund_failed" && alerts.all().length === 2 && book.length === 1 && st.count === 1 && st.reversals === 1 && st.refunded === 0, `${pressed.status} alerts=${alerts.all().length} book=${book.length} refunds=${st.count} reversals=${st.reversals}`);
    must(sweep.checked === 2 && sweep.confirmed === 1 && sweep.failed === 1 && sweep.errors === 0, JSON.stringify(sweep));
    return `Refund pressed again -> ${pressed.status}; sweep ${JSON.stringify(sweep)} (the healthy refund stays confirmed); still 1 refund, 1 reversal, 2 alerts`;
  });

  await step("4 Stripe's own 'refund failed' notification names this case", async () => {
    const ev = (await s.events.list({ types: ["refund.failed"], limit: 20 })).data.find((e) => (e.data.object as { id?: string }).id === firstFailed);
    must(!!ev, "Stripe sent no refund.failed event for this refund");
    must(ev!.livemode === false && refundCaseFromEvent(ev as never) === lKey, `mapped to ${refundCaseFromEvent(ev as never)}`);
    return `event ${ev!.type} (test mode) -> case ${lKey}; the case is then re-read from Stripe, the notification's own status is not used`;
  });

  await step("5 platform ledger after the failure: Stripe gave the refund money back; only the card fee is gone", async () => {
    const l = await ledger(L);
    must(l.refundsOut === 5000 && l.refundsReturned === 5000 && l.net === 5000 - l.fee, JSON.stringify(l));
    return `charge +5000, fee -${l.fee}, seller transfer -1425 and take-back +1425, refund -5000 and returned +5000 = ${l.net} held by the platform for the buyer`;
  });

  await step("6 staff re-send, pressed twice at the same moment and once more: Stripe accepts no second refund to this card; nothing is sent, staff told once", async () => {
    const before = alerts.all().length;
    const [x, y] = await Promise.all([
      recoverRefundCase(rec, store, alerts, { caseKey: lKey, staffRetry: true, orders }),
      recoverRefundCase(rec, store, alerts, { caseKey: lKey, staffRetry: true, orders }),
    ]);
    const z = await recoverRefundCase(rec, store, alerts, { caseKey: lKey, staffRetry: true, orders });
    const st = await stripeState(L, lKey), l = await ledger(L);
    must(st.count === 1 && st.statuses === "failed" && st.refunded === 0 && st.reversals === 1 && st.reversed === 1425, `refunds=${st.statuses} refunded=${st.refunded} reversals=${st.reversals}`);
    for (const r of [x, y, z]) must(r.action === "manual" && r.refundCase.status === "refund_failed" && r.refundCase.manualRefundRequired === true && r.refundCase.nextCheckAt == null && r.buyerStillOwedCents === 5000, `${r.action} ${r.refundCase.status} next=${r.refundCase.nextCheckAt}`);
    must(alerts.all().length === before + 1 && l.net === 5000 - l.fee && book.length === 1, `alerts ${before}->${alerts.all().length} ledger ${l.net}`);
    return `Stripe: "a previous attempt to refund this charge to the card failed"; refunds at Stripe still: ${st.statuses}; buyer owed 5000; seller share taken back once; platform holds ${l.net}; one extra staff alert for three presses; no further automatic re-tries scheduled`;
  });

  await step("7 the healthy refund on a normal card was never disturbed", async () => {
    const r = await recoverRefundCase(rec, store, alerts, { caseKey: nKey, orders });
    const st = await stripeState(N, nKey);
    must(r.action === "confirmed" && r.buyerRefundedCents === 3000 && r.buyerStillOwedCents === 0 && st.count === 1 && st.refunded === 3000 && !alerts.all().some((k) => k.caseKey === nKey), `${r.action} refunds=${st.count}`);
    return `still refunded (3000), 1 refund, 0 alerts, re-read count ${r.refundCase.recheckCount}`;
  });

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Test seller: ${seller}. Alerts raised: ${alerts.all().length}. Order book: ${book.join(" | ")}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error("ABORTED:", (e as Error).message); process.exit(2); });
