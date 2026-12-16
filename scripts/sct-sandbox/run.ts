// Separate Charges and Transfers mechanics against the Stripe TEST sandbox only.
// Fake money. Aborts if any object is live. Prints ids/amounts, never credentials.
import { createStripeClient, getTestStripe } from "../../src/lib/paymentClients.server";
import { reversalForRefundCents, transferIdempotencyKey } from "../../src/lib/sellerTransfers";

// SCT_OWN_TEST_KEY=1 runs against the owner's own Stripe account in TEST mode (key must be sk_test_; getTestStripe refuses anything else).
const ownTest = process.env["SCT_OWN_TEST_KEY"] === "1";
const s = ownTest ? getTestStripe() : createStripeClient("sandbox");
const results: { name: string; ok: boolean; blocked?: boolean; detail: string }[] = [];
const run = Date.now().toString(36);
const test = (o: { livemode?: boolean | null }) => { if (o.livemode !== false) throw new Error("ABORT: non-test object"); };
async function step(name: string, fn: () => Promise<string>) {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log(`PASS ${name} — ${detail}`); }
  catch (e) { const m = (e as Error).message; results.push({ name, ok: false, detail: m }); console.log(`FAIL ${name} — ${m}`); }
}
/** Steps that need a test connected seller account; reported as blocked (not passed) without one. */
let seller = "";
async function sellerStep(name: string, fn: () => Promise<string>) {
  if (!seller) { results.push({ name, ok: false, blocked: true, detail: "blocked: Connect is not enabled in the test sandbox" }); console.log(`BLOCKED ${name}`); return; }
  await step(name, fn);
}
const expectError = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as Error).message.slice(0, 140); } throw new Error("expected Stripe to refuse, but it succeeded"); };

async function main() {
  const platform = await s.accounts.retrieve();
  if (platform.id !== (ownTest ? "acct_1TTpKjEFKvOVcKUh" : "acct_1TTHMDCqPFhfPudT")) throw new Error("ABORT: not the expected test account");

  await step("seller onboarding (test connected account, transfers capability)", async () => {
    const a = await s.accounts.create({
      type: "custom", country: "US", email: `sct-${run}@example.com`, business_type: "individual",
      capabilities: ownTest ? { card_payments: { requested: true }, transfers: { requested: true } } : { transfers: { requested: true } },
      business_profile: { mcc: "5945", url: "https://pullbidlive.com", product_description: "Stage 1 test seller" },
      individual: { first_name: "Test", last_name: "Seller", email: `sct-${run}@example.com`, phone: "0000000000", ssn_last_4: "0000",
        dob: { day: 1, month: 1, year: 1901 }, address: { line1: "address_full_match", city: "Schenectady", state: "NY", postal_code: "12345", country: "US" } },
      external_account: "btok_us_verified",
      tos_acceptance: { date: Math.floor(Date.now() / 1000), ip: "8.8.8.8", ...(ownTest ? {} : { service_agreement: "recipient" as const }) },
      metadata: { seller_id: `stage1-${run}`, purpose: "stage1_sct_test" },
    });
    seller = a.id;
    let cap = a.capabilities?.transfers;
    for (let i = 0; i < 10 && cap !== "active"; i++) { await new Promise((r) => setTimeout(r, 1500)); cap = (await s.accounts.retrieve(seller)).capabilities?.transfers; }
    if (cap !== "active") throw new Error(`transfers capability is ${cap}`);
    return `${seller} transfers=active`;
  });

  const charge = async (amount: number, label: string) => {
    const pi = await s.paymentIntents.create({
      amount, currency: "usd", payment_method: "pm_card_bypassPending", payment_method_types: ["card"], confirm: true,
      transfer_group: `stage1_${run}_${label}`, description: `Stage 1 test ${label}`, metadata: { purpose: "stage1_sct_test" },
    }, { idempotencyKey: `stage1:pi:${run}:${label}` });
    test(pi);
    if (pi.status !== "succeeded") throw new Error(`charge status ${pi.status}`);
    const ch = await s.charges.retrieve(pi.latest_charge as string);
    return { pi, ch };
  };

  // Order A: $100.00 item, 5% commission -> seller net $95.00. Platform owns the charge.
  let A: Awaited<ReturnType<typeof charge>> | undefined;
  await step("buyer payment stays with the platform (no automatic seller transfer)", async () => {
    A = await charge(10000, "A");
    if (A.pi.transfer_data || A.pi.application_fee_amount || A.ch.transfer || A.ch.destination) throw new Error("charge routed money to a seller");
    const t = await s.transfers.list({ transfer_group: A.pi.transfer_group!, limit: 5 });
    if (t.data.length) throw new Error("a transfer exists before release");
    return `${A.pi.id} $100.00 succeeded, transfers at purchase: 0`;
  });
  if (!A) return;

  await step("failed buyer payment creates no charge and no transfer", async () => {
    const msg = await expectError(s.paymentIntents.create({ amount: 5000, currency: "usd", payment_method: "pm_card_chargeDeclined", payment_method_types: ["card"], confirm: true, transfer_group: `stage1_${run}_declined` }));
    const t = await s.transfers.list({ transfer_group: `stage1_${run}_declined`, limit: 5 });
    if (t.data.length) throw new Error("transfer exists for declined payment");
    return `declined: ${msg}`;
  });

  // Tier releases on seller net $95.00: 10% -> $9.50, then tier upgrade to 30% -> only the extra $19.00.
  const release = async (label: string, amount: number) => s.transfers.create({
    amount, currency: "usd", destination: seller, source_transaction: A!.ch.id, transfer_group: A!.pi.transfer_group!,
    metadata: { purpose: "stage1_sct_test", release: label },
  }, { idempotencyKey: transferIdempotencyKey("sandbox", `stage1-${run}-${label}`) });

  let t10 = "";
  await sellerStep("delivery release at 10% tier transfers exactly $9.50", async () => {
    const t = await release("tier10", 950); test(t); t10 = t.id;
    return `${t.id} amount=${t.amount} destination=${String(t.destination).slice(0, 9)}…`;
  });
  await sellerStep("retried release with the same key does not pay twice", async () => {
    const again = await release("tier10", 950);
    if (again.id !== t10) throw new Error("second transfer was created");
    const all = await s.transfers.list({ transfer_group: A!.pi.transfer_group!, limit: 10 });
    return `same transfer returned; transfers so far: ${all.data.length}, total ${all.data.reduce((n, x) => n + x.amount, 0)}`;
  });
  await sellerStep("retry with the same key but a different amount is refused", async () =>
    `refused: ${await expectError(s.transfers.create({ amount: 9500, currency: "usd", destination: seller, source_transaction: A!.ch.id }, { idempotencyKey: transferIdempotencyKey("sandbox", `stage1-${run}-tier10`) }))}`);
  let t30 = "";
  await sellerStep("tier upgrade to 30% transfers only the difference ($19.00), cumulative $28.50", async () => {
    const t = await release("tier30", 2850 - 950); t30 = t.id;
    const all = await s.transfers.list({ transfer_group: A!.pi.transfer_group!, limit: 10 });
    const total = all.data.reduce((n, x) => n + x.amount, 0);
    if (total !== 2850) throw new Error(`cumulative ${total}`);
    return `${t.id} amount=${t.amount}; cumulative ${total} of 9500 seller net`;
  });
  await sellerStep("Stripe refuses a transfer larger than the remaining charge", async () =>
    `refused: ${await expectError(s.transfers.create({ amount: 9000, currency: "usd", destination: seller, source_transaction: A!.ch.id }))}`);

  // Partial refund of $40.00 (40%). Seller share already transferred: 2850 -> reverse 40% = 1140.
  await step("partial refund reverses the matching share of released seller funds", async () => {
    const r = await s.refunds.create({ payment_intent: A!.pi.id, amount: 4000, metadata: { purpose: "stage1_sct_test" } }, { idempotencyKey: `stage1:refund:${run}:A:partial` });
    if (r.status !== "succeeded") throw new Error(`refund status ${r.status}`);
    if (!seller) return `refund ${r.id} $40.00 succeeded; nothing released yet, so no seller money to reverse`;
    const need = reversalForRefundCents({ refundCents: 4000, chargeCents: 10000, transferredCents: 2850, alreadyReversedCents: 0 });
    const rv1 = await s.transfers.createReversal(t30, { amount: Math.min(need, 1900) }, { idempotencyKey: `stage1:rev:${run}:t30:partial` });
    const rest = need - rv1.amount;
    const rv2 = rest > 0 ? await s.transfers.createReversal(t10, { amount: rest }, { idempotencyKey: `stage1:rev:${run}:t10:partial` }) : null;
    return `refund ${r.id} $40.00 succeeded; reversed ${rv1.amount}${rv2 ? ` + ${rv2.amount}` : ""} = ${need} of 2850 released`;
  });
  await step("duplicate refund request with the same key refunds once", async () => {
    const r2 = await s.refunds.create({ payment_intent: A!.pi.id, amount: 4000, metadata: { purpose: "stage1_sct_test" } }, { idempotencyKey: `stage1:refund:${run}:A:partial` });
    const ch = await s.charges.retrieve(A!.ch.id);
    if (ch.amount_refunded !== 4000) throw new Error(`amount_refunded ${ch.amount_refunded}`);
    return `${r2.id} returned again; charge refunded total ${ch.amount_refunded}`;
  });
  await step("full refund of the rest reverses every remaining released cent", async () => {
    const r = await s.refunds.create({ payment_intent: A!.pi.id, metadata: { purpose: "stage1_sct_test" } }, { idempotencyKey: `stage1:refund:${run}:A:rest` });
    if (!seller) { const c = await s.charges.retrieve(A!.ch.id); if (c.amount_refunded !== 10000) throw new Error(`refunded ${c.amount_refunded}`); return `refund ${r.id} status=${r.status}; charge refunded ${c.amount_refunded}`; }
    for (const id of [t30, t10]) {
      const t = await s.transfers.retrieve(id);
      const left = t.amount - t.amount_reversed;
      if (left > 0) await s.transfers.createReversal(id, { amount: left }, { idempotencyKey: `stage1:rev:${run}:${id}:rest` });
    }
    const ch = await s.charges.retrieve(A!.ch.id);
    const ts = await Promise.all([t10, t30].map((id) => s.transfers.retrieve(id)));
    const kept = ts.reduce((n, t) => n + t.amount - t.amount_reversed, 0);
    if (ch.amount_refunded !== 10000 || kept !== 0) throw new Error(`refunded ${ch.amount_refunded}, seller kept ${kept}`);
    return `refund ${r.id} status=${r.status}; charge refunded ${ch.amount_refunded}; seller keeps ${kept}`;
  });
  await sellerStep("Stripe refuses reversing more than was transferred", async () =>
    `refused: ${await expectError(s.transfers.createReversal(t10, { amount: 100 }))}`);
  await step("Stripe refuses refunding more than was charged", async () =>
    `refused: ${await expectError(s.refunds.create({ payment_intent: A!.pi.id, amount: 100 }))}`);

  // Order B: refund BEFORE any release -> no seller money involved at all.
  await step("refund before release needs no seller money", async () => {
    const B = await charge(2500, "B");
    const r = await s.refunds.create({ payment_intent: B.pi.id }, { idempotencyKey: `stage1:refund:${run}:B` });
    const t = await s.transfers.list({ transfer_group: B.pi.transfer_group!, limit: 5 });
    if (t.data.length) throw new Error("unexpected transfer");
    return `refund ${r.id} status=${r.status}; transfers: 0`;
  });

  // Order C: seller already paid out to bank -> insufficient seller balance on reversal.
  await sellerStep("refund after seller already withdrew: who funds it", async () => {
    const C = await charge(6000, "C");
    const t = await s.transfers.create({ amount: 5700, currency: "usd", destination: seller, source_transaction: C.ch.id, transfer_group: C.pi.transfer_group! }, { idempotencyKey: transferIdempotencyKey("sandbox", `stage1-${run}-C`) });
    const bal = await s.balance.retrieve({}, { stripeAccount: seller });
    const avail = bal.available.find((b) => b.currency === "usd")?.amount ?? 0;
    let paidOut = "seller bank payout not available in sandbox";
    if (avail > 0) { try { const p = await s.payouts.create({ amount: avail, currency: "usd" }, { stripeAccount: seller }); paidOut = `seller withdrew ${p.amount} to bank (${p.status})`; } catch (e) { paidOut = `payout: ${(e as Error).message.slice(0, 90)}`; } }
    const r = await s.refunds.create({ payment_intent: C.pi.id }, { idempotencyKey: `stage1:refund:${run}:C` });
    let reversal: string;
    try { const rv = await s.transfers.createReversal(t.id, { amount: 5700 }, { idempotencyKey: `stage1:rev:${run}:C` }); reversal = `reversal ${rv.id} accepted for ${rv.amount}`; }
    catch (e) { reversal = `reversal refused: ${(e as Error).message.slice(0, 120)}`; }
    const after = await s.balance.retrieve({}, { stripeAccount: seller });
    return `${paidOut}; buyer refund ${r.status} (platform-funded first); ${reversal}; seller balance now available=${after.available.map((b) => b.amount)} pending=${after.pending.map((b) => b.amount)}`;
  });

  const blocked = results.filter((r) => r.blocked).length;
  const failed = results.filter((r) => !r.ok && !r.blocked).length;
  console.log(`\n${results.length - failed - blocked} passed, ${failed} failed, ${blocked} blocked. Test seller: ${seller || "none"}`);
  await Bun.write(new URL(ownTest ? "./last-run-own-test.json" : "./last-run.json", import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), platform: platform.id, livemode: false, seller, results }, null, 2));
  if (failed) process.exit(1);
}
main().catch((e) => { console.error("run failed:", e?.message); process.exit(1); });
