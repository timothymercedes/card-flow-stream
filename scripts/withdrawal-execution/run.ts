/**
 * Seller withdrawal execution checks. ISOLATED draft backend only.
 *   Part A: the real sender and the real database steps against a scripted provider (faults on demand). No provider is contacted.
 *   Part B (--provider): the same sender against the Owner's payment account in TEST mode (genuine test bank payouts).
 * Usage: bun scripts/withdrawal-execution/run.ts [--provider]
 */
import { createClient } from "@supabase/supabase-js";
import { applyPayoutNotice, confirmWithdrawal, reconcileWithdrawalRecords, runDueWithdrawals, sendWithdrawal, type ProviderPayout, type SenderDeps, type WithdrawalProvider } from "../../src/lib/withdrawalSender.server";
import type { ProviderAccount } from "../../src/lib/withdrawalExecution";

const URL_ = process.env["SUPABASE_URL"] ?? "";
if (!URL_.startsWith("http://127.0.0.1:")) { console.error("REFUSED: this test only runs against a draft's own local backend"); process.exit(2); }
const SRK = process.env["SUPABASE_SERVICE_ROLE_KEY"]!, PUB = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const sb = createClient(URL_, SRK, { auth: { persistSession: false } });
const RUN = crypto.randomUUID().slice(0, 8);
const results: boolean[] = [];
function check(name: string, ok: unknown, got?: unknown) { results.push(!!ok); console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : `   [got ${JSON.stringify(got)?.slice(0, 400)}]`)); }
const must = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

// ---------- scripted provider
type Fault = null | "timeout_before" | "timeout_after" | "insufficient" | "list_down";
class Fake implements WithdrawalProvider {
  accts = new Map<string, ProviderAccount>(); bal = new Map<string, { available: number; pending: number }>();
  pays = new Map<string, ProviderPayout & { account: string }>(); keys = new Map<string, string>();
  created = 0; createCalls = 0; fault: Fault = null; livemode = false;
  conn() { return Object.assign(new Error("connection lost"), { type: "StripeConnectionError" }); }
  accounts = { retrieve: async (id: string) => { const a = this.accts.get(id); if (!a) throw Object.assign(new Error("no such account"), { type: "StripeInvalidRequestError", statusCode: 404 }); return a; } };
  balance = { retrieve: async (_p: Record<string, never>, o: { stripeAccount: string }) => { const b = this.bal.get(o.stripeAccount) ?? { available: 0, pending: 0 }; return { livemode: this.livemode, available: [{ amount: b.available, currency: "usd" }], pending: [{ amount: b.pending, currency: "usd" }] }; } };
  payouts = {
    create: async (p: { amount: number; currency: string; destination: string; method: "standard"; metadata: Record<string, string> }, o: { stripeAccount: string; idempotencyKey?: string }) => {
      this.createCalls++;
      const seen = o.idempotencyKey ? this.keys.get(o.idempotencyKey) : undefined;
      if (seen) return this.pays.get(seen)!;
      if (this.fault === "timeout_before") { this.fault = null; throw this.conn(); }
      const b = this.bal.get(o.stripeAccount) ?? { available: 0, pending: 0 };
      if (this.fault === "insufficient" || b.available < p.amount) { this.fault = null; throw Object.assign(new Error("You have insufficient funds"), { type: "StripeInvalidRequestError", statusCode: 400, code: "balance_insufficient" }); }
      const id = "po_fx" + crypto.randomUUID().replace(/-/g, "").slice(0, 18);
      b.available -= p.amount; this.bal.set(o.stripeAccount, b);
      this.pays.set(id, { id, amount: p.amount, currency: p.currency, status: "pending", livemode: this.livemode, created: Math.floor(Date.now() / 1000), metadata: p.metadata, account: o.stripeAccount });
      if (o.idempotencyKey) this.keys.set(o.idempotencyKey, id);
      this.created++;
      if (this.fault === "timeout_after") { this.fault = null; throw this.conn(); }
      return this.pays.get(id)!;
    },
    retrieve: async (id: string, _p: Record<string, never>, o: { stripeAccount: string }) => { const p = this.pays.get(id); if (!p || p.account !== o.stripeAccount) throw Object.assign(new Error("no such payout"), { type: "StripeInvalidRequestError", statusCode: 404 }); return p; },
    list: async (_p: unknown, o: { stripeAccount: string }) => { if (this.fault === "list_down") { this.fault = null; throw this.conn(); } return { data: [...this.pays.values()].filter((p) => p.account === o.stripeAccount), has_more: false }; },
  };
  set(id: string, status: string, failure?: string) { const p = this.pays.get(id)!; p.status = status; if (failure) p.failure_message = failure; }
  forRequest(reqId: string) { return [...this.pays.values()].filter((p) => p.metadata?.["payout_request_id"] === reqId); }
}
const fake = new Fake();
// Keep a batch regression scoped to this run's fixtures: older draft requests are legitimate records, but do not
// belong to this scripted provider and may fill the 100-row page before this run's requests are reached.
const scopedDb = { from: sb.from.bind(sb), rpc: async (fn: string, args: Record<string, unknown>) => {
  const result = await sb.rpc(fn as never, args as never);
  if (fn === "withdrawal_due" && !result.error) {
    const ids = [...fake.accts.values()].map(a => a.metadata?.["seller_id"]).filter(Boolean);
    const rows = (await sb.from("payout_requests").select("id,user_id,status").in("user_id", ids as string[])).data ?? [];
    const own = new Set(rows.map(r => r.id));
    const due = ((result.data ?? []) as unknown as Array<{ payout_request_id: string; kind: string; seller_id: string }>).filter(r => own.has(r.payout_request_id));
    for (const r of rows) if (r.status === "requested" && !due.some(x => x.payout_request_id === r.id)) due.push({ payout_request_id: r.id, kind: "new", seller_id: r.user_id });
    return { data: due, error: null };
  }
  return result;
} };
const deps = (worker = "w-" + crypto.randomUUID().slice(0, 6), provider: WithdrawalProvider = fake): SenderDeps => ({ db: scopedDb as never, provider, mode: "test", worker });

// ---------- fixtures
async function user(tag: string) {
  const email = `we-${RUN}-${tag}@example.com`, password = "We!" + crypto.randomUUID();
  const u = must(await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `we${RUN}${tag}` } })).user!;
  const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
  must(await anon.auth.signInWithPassword({ email, password }));
  return { id: u.id, client: anon };
}
let BUYER: { id: string };
type Seller = { id: string; client: ReturnType<typeof createClient>; acct: string; orders: string[] };
async function seller(tag: string, dollars = 100, acctId?: string): Promise<Seller> {
  const u = await user(tag); const acct = acctId ?? `acct_fx${RUN}${tag}`;
  must(await sb.from("stripe_test_accounts" as never).insert({ seller_id: u.id, stripe_account_id: acct, charges_enabled: true, payouts_enabled: true, details_submitted: true, transfers_active: true, onboarding_status: "complete", country: "US" } as never));
  // The existing request rule looks for the seller's verified account record; fixture only (never used to send).
  must(await sb.from("stripe_accounts" as never).insert({ seller_id: u.id, stripe_account_id: `acct_fixtureonly${RUN}${tag}`, charges_enabled: true, payouts_enabled: true, details_submitted: true } as never));
  const st = await sb.from("seller_trust" as never).upsert({ user_id: u.id, manual_override_pct: 50 } as never, { onConflict: "user_id" }); if (st.error) throw new Error(st.error.message);
  const o = must(await sb.from("orders").insert({ buyer_id: BUYER.id, seller_id: u.id, title: `WE ${RUN} ${tag}`, amount: dollars, ship_name: "T", ship_address: "1 Test St", ship_city: "Testville", ship_zip: "10001" } as never).select("id").single()) as { id: string };
  must(await sb.from("orders").update({ payment_status: "paid", seller_payout_amount: dollars, carrier_delivered_at: "2026-12-01T00:00:00Z", payout_eligible_at: "2026-12-01T04:00:00Z" } as never).eq("id", o.id));
  fake.accts.set(acct, { id: acct, payouts_enabled: true, metadata: { seller_id: u.id }, settings: { payouts: { schedule: { interval: "manual" } } }, external_accounts: { data: [{ id: "ba_fx" + tag, last4: "6789", currency: "usd", default_for_currency: true }] } });
  fake.bal.set(acct, { available: 100000, pending: 0 });
  return { ...u, acct, orders: [o.id] };
}
const rpc = async (fn: string, args: Record<string, unknown>) => sb.rpc(fn as never, args as never);
// As the app does: what the seller confirmed (masked destination, same account) is recorded before the request exists;
// the sender refuses to pay a withdrawal without it.
async function request(s: Seller, cents: number) {
  const key = crypto.randomUUID();
  must(await sb.from("audit_logs" as never).insert({ actor_id: s.id, action: "withdrawal.destination_confirmed", target_type: "payout_request", meta: { request_key: key, account: s.acct, kind: "bank", last4: "6789", amount_cents: cents, environment: "test" } } as never));
  const r = await rpc("seller_request_withdrawal", { _seller: s.id, _amount_cents: cents, _key: key }); if (r.error) throw new Error(r.error.message); return (r.data as { id: string }).id;
}
const reqRow = async (id: string) => must(await sb.from("payout_requests").select("status,stripe_transfer_id,failure_reason,reversed_at" as never).eq("id", id).single()) as unknown as { status: string; stripe_transfer_id: string | null; failure_reason: string | null; reversed_at: string | null };
const exRow = async (id: string) => (await sb.from("payout_executions" as never).select("*").eq("payout_request_id", id).maybeSingle()).data as unknown as { state: string; provider_payout_id: string | null; attempts: number; last_error: string | null; idempotency_key: string } | null;
const events = async (id: string) => ((await sb.from("payout_execution_events" as never).select("event,alert,details").eq("payout_request_id", id).order("id")).data ?? []) as unknown as Array<{ event: string; alert: boolean; details: Record<string, unknown> }>;
const available = async (s: Seller) => Number(((await sb.from("v_seller_available_balance" as never).select("available_cents").eq("seller_id", s.id).maybeSingle()).data as { available_cents?: number } | null)?.available_cents ?? 0);
const allocated = async (id: string) => (((await sb.from("payout_ledger_events" as never).select("amount_cents,event").eq("details->>payout_request_id", id)).data ?? []) as unknown as Array<{ amount_cents: number }>).reduce((a, e) => a + e.amount_cents, 0);
const makeDue = async (id: string) => { must(await sb.from("payout_executions" as never).update({ next_attempt_at: new Date(Date.now() - 1000).toISOString(), lease_until: null, lease_owner: null } as never).eq("payout_request_id", id)); };
const notice = (type: string, p: { id: string; metadata?: Record<string, string> | null }, account: string, over: Record<string, unknown> = {}) => ({ id: "evt_fx" + crypto.randomUUID().replace(/-/g, ""), type, livemode: false, account, data: { object: { ...p } }, ...over });
const send = (id: string, s: Seller, d = deps()) => sendWithdrawal(id, s.id, d);

async function partA() {
  BUYER = await user("buyer");
  console.log("\n== A. Sender and database steps with a scripted provider (no provider contacted) ==");
  // A1 normal path
  const a = await seller("a"); check("fixture: $50.00 available", (await available(a)) === 5000);
  const a1 = await request(a, 3000);
  let r = await send(a1, a);
  check("a sent withdrawal is 'submitted' at the provider, not completed", r.outcome === "submitted" && (await reqRow(a1)).status === "processing" && (await exRow(a1))?.state === "submitted", [r, await reqRow(a1)]);
  check("the amount stays reserved while it is on its way (a second $30.00 is refused)", !!(await rpc("seller_request_withdrawal", { _seller: a.id, _amount_cents: 3000, _key: crypto.randomUUID() })).error);
  check("the retry key is the withdrawal's own, fixed before the provider was asked", (await exRow(a1))?.idempotency_key === `withdrawal:test:${a1}`);
  const po1 = (await exRow(a1))!.provider_payout_id!;
  check("sending again does nothing (one payout at the provider)", (await send(a1, a)).outcome === "skip" && fake.forRequest(a1).length === 1);
  check("while the bank has not confirmed, checking again changes nothing", (await confirmWithdrawal(a1, deps())).outcome === "unchanged" && (await reqRow(a1)).status === "processing");
  fake.set(po1, "paid");
  r = await confirmWithdrawal(a1, deps());
  const q = await reqRow(a1);
  check("provider-confirmed paid completes the withdrawal with the bank payout as its reference", r.outcome === "paid" && q.status === "completed" && q.stripe_transfer_id === po1, [r, q]);
  check("completion took exactly the amount from the seller's orders", (await allocated(a1)) === 3000 && (await available(a)) === 2000, [await allocated(a1), await available(a)]);
  check("confirming again changes nothing", (await confirmWithdrawal(a1, deps())).outcome === "unchanged" && (await allocated(a1)) === 3000);

  // A2 simultaneous senders
  const b = await seller("b"); const b1 = await request(b, 5000);
  const outs = await Promise.all(Array.from({ length: 8 }, () => send(b1, b)));
  check("8 simultaneous senders: exactly one payout is created", fake.forRequest(b1).length === 1 && outs.filter((o) => o.outcome === "submitted").length === 1 && outs.every((o) => ["submitted", "skip"].includes(o.outcome)), outs.map((o) => o.outcome));

  // A3 timeout before the provider accepted
  const c = await seller("c"); const c1 = await request(c, 5000);
  fake.fault = "timeout_before"; r = await send(c1, c);
  check("no clear answer: nothing is decided and the amount stays reserved", r.outcome === "uncertain" && (await exRow(c1))?.state === "sending" && (await reqRow(c1)).status === "processing", r);
  check("it is not retried before it is due", (await send(c1, c)).outcome === "skip");
  await makeDue(c1); r = await send(c1, c);
  check("retry after a lost request: looked for the payout first, found none, sent once with the same key", r.outcome === "submitted" && fake.forRequest(c1).length === 1 && (await exRow(c1))?.attempts === 2, [r, await exRow(c1)]);

  // A4 timeout after the provider accepted
  const d = await seller("d"); const d1 = await request(d, 5000); const before = fake.created;
  fake.fault = "timeout_after"; r = await send(d1, d);
  check("timeout after the provider accepted: recorded as unclear, not as failed", r.outcome === "uncertain" && fake.forRequest(d1).length === 1 && (await reqRow(d1)).status === "processing");
  await makeDue(d1); const callsBefore = fake.createCalls; r = await send(d1, d);
  check("retry finds the payout that already exists and does not ask for another", r.outcome === "submitted" && fake.created === before + 1 && fake.createCalls === callsBefore && (await exRow(d1))?.provider_payout_id === fake.forRequest(d1)[0]?.id, [r, fake.created - before]);

  // A5 worker crash after the provider accepted (no database step ran afterwards)
  const e = await seller("e"); const e1 = await request(e, 5000);
  const plan = must(await rpc("withdrawal_begin", { _id: e1, _environment: "test", _account: e.acct, _destination: "ba_fxe", _last4: "6789", _currency: "usd", _worker: "crashed-worker" })) as { outcome: string; idempotency_key: string };
  await fake.payouts.create({ amount: 5000, currency: "usd", destination: "ba_fxe", method: "standard", metadata: { payout_request_id: e1, seller_id: e.id } }, { stripeAccount: e.acct, idempotencyKey: plan.idempotency_key });
  check("while the crashed sender's claim is fresh, no other sender touches it", (await send(e1, e)).outcome === "skip" && (await exRow(e1))?.state === "sending");
  await makeDue(e1); r = await send(e1, e);
  check("after a crash: the next sender adopts the existing payout (still one)", r.outcome === "submitted" && fake.forRequest(e1).length === 1, r);

  // A6 worker crash before the provider was asked
  const f = await seller("f"); const f1 = await request(f, 5000);
  must(await rpc("withdrawal_begin", { _id: f1, _environment: "test", _account: f.acct, _destination: "ba_fxf", _last4: "6789", _currency: "usd", _worker: "crashed-worker" }));
  await makeDue(f1); r = await send(f1, f);
  check("after a crash before sending: sent once", r.outcome === "submitted" && fake.forRequest(f1).length === 1, r);
  // A7 cannot look for the payout -> does not send blindly
  const g = await seller("g"); const g1 = await request(g, 5000);
  fake.fault = "timeout_before"; await send(g1, g); await makeDue(g1);
  fake.fault = "list_down"; const cc = fake.createCalls; r = await send(g1, g);
  check("when the provider cannot be searched, nothing is re-sent blindly", r.outcome === "uncertain" && fake.createCalls === cc && fake.forRequest(g1).length === 0, r);

  // A8 provider refuses for insufficient funds at the moment of sending
  const h = await seller("h"); const h1 = await request(h, 5000);
  fake.fault = "insufficient"; r = await send(h1, h);
  const hq = await reqRow(h1);
  check("provider refusal (insufficient funds): withdrawal failed, never completed", r.outcome === "refused" && hq.status === "failed" && (await exRow(h1))?.state === "failed" && fake.forRequest(h1).length === 0, [r, hq]);
  check("the refused amount is released for a new request", !(await rpc("seller_request_withdrawal", { _seller: h.id, _amount_cents: 5000, _key: crypto.randomUUID() })).error);
  check("a refusal raises an alert", (await events(h1)).some((x) => x.event === "refused" && x.alert));

  // A9 provider balance checks before claiming
  const i = await seller("i"); const i1 = await request(i, 5000);
  fake.bal.set(i.acct, { available: 1000, pending: 9000 }); r = await send(i1, i);
  check("provider funds still settling: held, nothing claimed or sent", r.reason === "provider_funds_settling" && (await reqRow(i1)).status === "requested" && !(await exRow(i1)), r);
  fake.bal.set(i.acct, { available: -5700, pending: 0 }); r = await send(i1, i);
  check("provider balance cannot cover it: held with an alert, nothing sent", r.reason === "provider_balance_short" && (await events(i1)).some((x) => x.details["reason"] === "provider_balance_short" && x.alert) && fake.forRequest(i1).length === 0, r);
  await send(i1, i); check("the same pause is recorded once, not on every pass", (await events(i1)).filter((x) => x.details["reason"] === "provider_balance_short").length === 1);
  fake.bal.set(i.acct, { available: 5000, pending: 0 }); check("once the funds are there it is sent", (await send(i1, i)).outcome === "submitted");

  // A10 bank payout fails before it is paid
  const j = await seller("j"); const j1 = await request(j, 5000); await send(j1, j); const jp = fake.forRequest(j1)[0]!;
  fake.set(jp.id, "failed", "account_closed");
  let n = await applyPayoutNotice(notice("payout.failed", jp, j.acct), deps());
  check("bank payout failed: withdrawal failed and the amount released", n.outcome === "failed" && (await reqRow(j1)).status === "failed" && (await available(j)) === 5000 && !(await rpc("seller_request_withdrawal", { _seller: j.id, _amount_cents: 5000, _key: crypto.randomUUID() })).error, n);

  // A11 paid, then returned by the bank
  const k = await seller("k"); const k1 = await request(k, 5000); await send(k1, k); const kp = fake.forRequest(k1)[0]!;
  fake.set(kp.id, "paid"); const paidEvt = notice("payout.paid", kp, k.acct);
  n = await applyPayoutNotice(paidEvt, deps());
  check("signed paid notice: completed", n.outcome === "paid" && (await reqRow(k1)).status === "completed" && (await available(k)) === 0, n);
  check("the same notice delivered again is applied once", (await applyPayoutNotice(paidEvt, deps())).outcome === "duplicate" && (await allocated(k1)) === 5000);
  fake.set(kp.id, "failed", "no_account");
  n = await applyPayoutNotice(notice("payout.failed", kp, k.acct), deps());
  const kq = await reqRow(k1);
  check("bank return after paid: reversed, orders restored, balance available again", n.outcome === "returned" && kq.status === "failed" && !!kq.reversed_at && (await available(k)) === 5000 && (await allocated(k1)) === 0, [n, kq, await available(k)]);
  n = await applyPayoutNotice(notice("payout.paid", kp, k.acct), deps());
  check("a late 'paid' notice after the return does not pay it again (provider state decides)", n.outcome === "unchanged" && (await reqRow(k1)).status === "failed" && (await exRow(k1))?.state === "returned", n);

  // A12 a notice's own copy is never trusted
  const l = await seller("l"); const l1 = await request(l, 5000); await send(l1, l); const lp = fake.forRequest(l1)[0]!;
  n = await applyPayoutNotice(notice("payout.paid", { ...lp, status: "paid" } as never, l.acct), deps());
  check("a notice saying 'paid' while the provider says 'pending' completes nothing", n.outcome === "unchanged" && (await reqRow(l1)).status === "processing", n);
  n = await applyPayoutNotice(notice("payout.paid", lp, l.acct, { livemode: true }), deps());
  check("a notice from the other environment is ignored", n.outcome === "wrong_environment" && (await reqRow(l1)).status === "processing");
  n = await applyPayoutNotice(notice("payout.paid", lp, a.acct), deps());
  check("a notice naming another seller's account is refused with an alert", n.outcome === "mismatch" && (await reqRow(l1)).status === "processing" && (await events(l1)).some((x) => x.details["reason"] === "notice_from_another_account" && x.alert), n);
  n = await applyPayoutNotice(notice("payout.paid", { id: "po_unrelated123" }, l.acct), deps());
  check("a payout that is not a withdrawal (for example an automatic one) is left alone", n.outcome === "not_a_withdrawal");
  // a second payout claiming the same withdrawal, and a payout with another amount
  fake.bal.set(l.acct, { available: 100000, pending: 0 });
  const rogue = await fake.payouts.create({ amount: 5000, currency: "usd", destination: "ba_fxl", method: "standard", metadata: { payout_request_id: l1, seller_id: l.id } }, { stripeAccount: l.acct });
  fake.set(rogue.id, "paid");
  n = await applyPayoutNotice(notice("payout.paid", rogue, l.acct), deps());
  check("a second payout claiming the same withdrawal is never applied; alert raised", n.outcome === "mismatch" && (await reqRow(l1)).status === "processing" && (await events(l1)).some((x) => x.event === "mismatch" && x.alert), n);
  const m = await seller("m"); const m1 = await request(m, 5000);
  must(await rpc("withdrawal_begin", { _id: m1, _environment: "test", _account: m.acct, _destination: "ba_fxm", _last4: "6789", _currency: "usd", _worker: "w-direct" }));
  const wrongAmt = await fake.payouts.create({ amount: 4999, currency: "usd", destination: "ba_fxm", method: "standard", metadata: { payout_request_id: m1, seller_id: m.id } }, { stripeAccount: m.acct });
  n = await applyPayoutNotice(notice("payout.created", wrongAmt, m.acct), deps());
  check("a payout of a different amount is never matched to the withdrawal", n.outcome === "mismatch" && (await exRow(m1))?.state === "sending" && !(await exRow(m1))?.provider_payout_id, n);

  // A13 holds at the moment of sending
  const o = await seller("o"); const o1 = await request(o, 5000);
  const hold = must(await sb.from("account_holds" as never).insert({ user_id: o.id, status: "active", reason: "test hold" } as never).select("id").single()) as unknown as { id: string };
  r = await send(o1, o);
  check("an account hold placed after the request: nothing is sent, the amount stays reserved", r.outcome === "held" && r.reason === "account_hold" && (await reqRow(o1)).status === "requested" && fake.forRequest(o1).length === 0, r);
  must(await sb.from("account_holds" as never).update({ status: "cleared" } as never).eq("id", hold.id));
  must(await sb.from("seller_trust" as never).update({ frozen: true } as never).eq("user_id", o.id));
  r = await send(o1, o); check("frozen earnings: nothing is sent", r.reason === "earnings_frozen" && fake.forRequest(o1).length === 0, r);
  must(await sb.from("seller_trust" as never).update({ frozen: false } as never).eq("user_id", o.id));
  check("when the holds are lifted it is sent", (await send(o1, o)).outcome === "submitted");

  // A14 refund races
  const p = await seller("p"); const p1 = await request(p, 5000);
  must(await sb.from("orders").update({ refunded_amount: 100 } as never).eq("id", p.orders[0]!));
  r = await send(p1, p);
  check("refund before sending: the withdrawal is cancelled, nothing is sent", r.outcome === "rejected" && (await reqRow(p1)).status === "failed" && fake.forRequest(p1).length === 0 && !(await exRow(p1)), r);
  const s2 = await seller("q"); const q1 = await request(s2, 5000); await send(q1, s2); const qp = fake.forRequest(q1)[0]!;
  must(await sb.from("orders").update({ refunded_amount: 100 } as never).eq("id", s2.orders[0]!));
  fake.set(qp.id, "paid"); n = await applyPayoutNotice(notice("payout.paid", qp, s2.acct), deps());
  check("refund while the payout was on its way: paid by the bank is flagged for review, not silently completed", n.outcome === "needs_review" && (await reqRow(q1)).status === "processing" && (await events(q1)).some((x) => x.event === "paid_not_recorded" && x.alert), n);

  // A15 destination ownership
  const t = await seller("t"); const t1 = await request(t, 5000);
  fake.accts.get(t.acct)!.metadata = { seller_id: a.id }; r = await send(t1, t);
  check("an account labelled for another seller is refused with an alert", r.reason === "not_owner" && fake.forRequest(t1).length === 0 && (await events(t1)).some((x) => x.alert), r);
  fake.accts.get(t.acct)!.metadata = { seller_id: t.id };
  let bad = await rpc("withdrawal_begin", { _id: t1, _environment: "test", _account: a.acct, _destination: "ba_fxa", _last4: "6789", _currency: "usd", _worker: "w-direct" });
  check("the database refuses another seller's payout account", /not the one on record/.test(bad.error?.message ?? ""), bad.error);
  bad = await rpc("withdrawal_begin", { _id: t1, _environment: "live", _account: t.acct, _destination: "ba_fxt", _last4: "6789", _currency: "usd", _worker: "w-direct" });
  check("a test seller account is refused for a real payout", /not the one on record/.test(bad.error?.message ?? ""), bad.error);
  bad = await rpc("withdrawal_begin", { _id: t1, _environment: "test", _account: t.acct, _destination: "ba_fxt", _last4: "6789", _currency: "eur", _worker: "w-direct" });
  check("another currency is refused", /US dollars/.test(bad.error?.message ?? ""), bad.error);
  bad = await rpc("withdrawal_begin", { _id: t1, _environment: "test", _account: t.acct, _destination: "acct_x", _last4: null, _currency: "usd", _worker: "w-direct" });
  check("a destination that is not a bank destination is refused", /bank destination/.test(bad.error?.message ?? ""), bad.error);
  fake.accts.get(t.acct)!.settings = { payouts: { schedule: { interval: "daily" } } }; r = await send(t1, t);
  check("an account the provider pays out by itself is not sent to (alert)", r.reason === "payout_schedule_not_manual" && (await reqRow(t1)).status === "requested", r);
  fake.accts.get(t.acct)!.settings = { payouts: { schedule: { interval: "manual" } } };
  fake.fault = "timeout_before"; await send(t1, t); await makeDue(t1);
  fake.accts.get(t.acct)!.external_accounts = { data: [{ id: "ba_changed", last4: "0001", currency: "usd", default_for_currency: true }] };
  r = await send(t1, t);
  check("bank destination changed in the middle of sending: stopped for review, nothing sent", (await exRow(t1))?.state === "needs_review" && fake.forRequest(t1).length === 0, [r, await exRow(t1)]);

  // A16 retry-key window
  const u = await seller("u"); const u1 = await request(u, 5000);
  must(await rpc("claim_payout", { _id: u1 }));
  must(await sb.from("payout_executions" as never).insert({ payout_request_id: u1, seller_id: u.id, amount_cents: 5000, currency: "usd", environment: "test", provider_account_id: u.acct, destination_id: "ba_fxu", idempotency_key: `withdrawal:test:${u1}`, state: "sending", attempts: 1, started_at: new Date(Date.now() - 24 * 3600000).toISOString() } as never));
  r = await send(u1, u);
  check("after the provider's retry-key window, nothing is re-sent; it goes to review with an alert", r.reason === "needs_review" && fake.forRequest(u1).length === 0 && (await events(u1)).some((x) => x.event === "retry_window_ended" && x.alert), r);

  // A17 records cannot be altered; members cannot run any step
  const anyEx = a1;
  check("the amount of a sending record cannot be changed", !!(await sb.from("payout_executions" as never).update({ amount_cents: 1 } as never).eq("payout_request_id", anyEx)).error);
  check("a paid record cannot go back to sending", !!(await sb.from("payout_executions" as never).update({ state: "sending" } as never).eq("payout_request_id", anyEx)).error);
  check("the bank payout of a record cannot be replaced", !!(await sb.from("payout_executions" as never).update({ provider_payout_id: "po_other" } as never).eq("payout_request_id", anyEx)).error);
  check("a sending record cannot be removed", !!(await sb.from("payout_executions" as never).delete().eq("payout_request_id", anyEx)).error);
  check("history cannot be changed or removed", !!(await sb.from("payout_execution_events" as never).update({ event: "x" } as never).eq("payout_request_id", anyEx)).error && !!(await sb.from("payout_execution_events" as never).delete().eq("payout_request_id", anyEx)).error);
  const mine = (await a.client.from("payout_executions" as never).select("payout_request_id")).data as unknown[] | null;
  const theirs = (await b.client.from("payout_executions" as never).select("payout_request_id").eq("payout_request_id", a1)).data as unknown[] | null;
  check("a seller reads only their own sending records", (mine?.length ?? 0) === 1 && (theirs?.length ?? 0) === 0, [mine, theirs]);
  check("a seller cannot read the internal history", (((await a.client.from("payout_execution_events" as never).select("id")).data as unknown[] | null)?.length ?? 0) === 0);
  await b.client.from("payout_executions" as never).update({ last_error: "member-edit" } as never).eq("payout_request_id", b1);
  await b.client.from("payout_executions" as never).insert({ payout_request_id: g1, seller_id: b.id, amount_cents: 1, currency: "usd", environment: "test", provider_account_id: b.acct, destination_id: "ba_x", idempotency_key: "member", state: "paid", provider_payout_id: "po_member" } as never);
  check("a member cannot write or add a sending record", (await exRow(b1))?.last_error !== "member-edit" && !(((await sb.from("payout_executions" as never).select("payout_request_id").eq("idempotency_key", "member")).data as unknown[] | null)?.length));
  const steps: Array<[string, Record<string, unknown>]> = [
    ["withdrawal_begin", { _id: b1, _environment: "test", _account: b.acct, _destination: "ba_x", _last4: null, _currency: "usd", _worker: "member" }],
    ["withdrawal_apply_provider_state", { _id: b1, _payout_id: "po_x", _status: "paid", _amount_cents: 5000, _currency: "usd", _account: b.acct, _livemode: false, _event_id: null, _failure: null }],
    ["withdrawal_refused", { _id: b1, _reason: "x", _worker: "member" }], ["withdrawal_uncertain", { _id: b1, _error: "x", _worker: "member" }],
    ["withdrawal_due", { _limit: 5 }], ["withdrawal_reconciliation_report", {}], ["withdrawal_note_hold", { _id: b1, _seller: b.id, _reason: "x", _alert: false }],
    ["withdrawal_log", { _id: b1, _seller: b.id, _event: "x", _from: null, _to: null, _details: {}, _alert: false }],
  ];
  const memberRuns = await Promise.all(steps.map(([fn, args]) => b.client.rpc(fn as never, args as never)));
  const visitor = createClient(URL_, PUB, { auth: { persistSession: false } });
  const visitorRuns = await Promise.all(steps.map(([fn, args]) => visitor.rpc(fn as never, args as never)));
  check("no member can run any sending step", memberRuns.every((x) => !!x.error), memberRuns.map((x) => x.error?.code));
  check("no visitor can run any sending step", visitorRuns.every((x) => !!x.error));
  check("member attempts changed nothing", (await exRow(b1))?.state === "submitted" && (await reqRow(b1)).status === "processing");

  // A18 one pass over everything due; partial failures stay independent
  const v = await seller("v"); const w = await seller("w"); const v1 = await request(v, 5000); const w1 = await request(w, 5000);
  fake.bal.set(v.acct, { available: 0, pending: 0 }); fake.accts.get(v.acct)!.payouts_enabled = true;
  // v: provider refuses at create (balance check passes on a stale read); w: goes through
  const stale: WithdrawalProvider = { ...fake, accounts: fake.accounts, payouts: fake.payouts, balance: { retrieve: async () => ({ livemode: false, available: [{ amount: 999999, currency: "usd" }], pending: [] }) } };
  const pass = await runDueWithdrawals(deps("w-pass", stale), 100);
  const byId = new Map(pass.map((x) => [x.id, x.outcome]));
  check("one pass: one withdrawal refused by the provider, another sent; neither affects the other", byId.get(v1) === "refused" && byId.get(w1) === "submitted" && (await reqRow(v1)).status === "failed" && (await reqRow(w1)).status === "processing", [byId.get(v1), byId.get(w1)]);
  fake.set(fake.forRequest(w1)[0]!.id, "paid"); fake.set(fake.forRequest(b1)[0]!.id, "paid");
  const pass2 = new Map((await runDueWithdrawals(deps("w-pass2"), 100)).map((x) => [x.id, x.outcome]));
  check("the pass confirms payouts the bank has paid, without any notice arriving", pass2.get(w1) === "paid" && pass2.get(b1) === "paid" && (await reqRow(w1)).status === "completed", [pass2.get(w1), pass2.get(b1)]);
  fake.set(fake.forRequest(w1)[0]!.id, "failed", "returned later");
  const pass3 = new Map((await runDueWithdrawals(deps("w-pass3"), 100)).map((x) => [x.id, x.outcome]));
  check("the pass also catches a bank return that arrives after 'paid'", pass3.get(w1) === "returned" && (await available(w)) === 5000, pass3.get(w1));

  // A19 accounting invariants over everything this run did
  const mineIds = [a1, b1, c1, d1, e1, f1, g1, h1, i1, j1, k1, l1, m1, o1, p1, q1, t1, u1, v1, w1];
  const rows = (must(await sb.from("payout_requests").select("id,status,amount_cents,stripe_transfer_id").in("id", mineIds)) as unknown) as Array<{ id: string; status: string; amount_cents: number; stripe_transfer_id: string | null }>;
  let sound = true; const why: unknown[] = [];
  for (const row of rows) {
    const ex = await exRow(row.id); const alloc = await allocated(row.id); const atProvider = fake.forRequest(row.id);
    if (row.status === "completed" && !(ex?.state === "paid" && alloc === row.amount_cents && fake.pays.get(row.stripe_transfer_id!)?.status === "paid")) { sound = false; why.push(["completed", row.id, ex?.state, alloc]); }
    if (row.status !== "completed" && alloc !== 0) { sound = false; why.push(["alloc", row.id, alloc]); }
    if (row.id !== l1 && row.id !== m1 && atProvider.length > 1) { sound = false; why.push(["dup", row.id]); }
    if (ex?.provider_payout_id && !atProvider.some((x) => x.id === ex.provider_payout_id)) { sound = false; why.push(["ghost", row.id]); }
    if (ex && ["sending", "submitted"].includes(ex.state) && row.status !== "processing") { sound = false; why.push(["open", row.id, row.status]); }
  }
  check("invariants: completed only with a provider-paid payout and matching order amounts; nothing else took earnings; no duplicate payouts", sound, why);
  const rec = await reconcileWithdrawalRecords(sb as never);
  const rep = rec.report as Record<string, string[]>;
  check("reconciliation lists exactly the withdrawals that need a person (review items), and none completed without a confirmed payout", !rec.clean && [q1, t1, u1].every((x) => rep["needs_review"]?.includes(x)) && !mineIds.some((x) => rep["completed_without_confirmed_payout"]?.includes(x) || rep["paid_but_not_completed"]?.includes(x) || rep["completed_amount_not_matching_orders"]?.includes(x) || rep["open_but_request_closed"]?.includes(x)), rep);
  const alerts1 = ((await sb.from("financial_integrity_alerts" as never).select("id").eq("kind", "withdrawal_reconciliation").is("resolved_at", null)).data as unknown[] | null)?.length ?? 0;
  await reconcileWithdrawalRecords(sb as never);
  const alerts2 = ((await sb.from("financial_integrity_alerts" as never).select("id").eq("kind", "withdrawal_reconciliation").is("resolved_at", null)).data as unknown[] | null)?.length ?? 0;
  check("reconciliation raises one Owner alert, not one per run", alerts1 >= 1 && alerts2 === alerts1, [alerts1, alerts2]);
}

async function partB() {
  console.log("\n== B. Genuine TEST-mode bank payouts on the Owner's payment account (no real money) ==");
  const key = process.env["STRIPE_TEST_SECRET_KEY"] ?? "";
  if (!/^(sk|rk)_test_/.test(key)) { console.log("BLOCKED  test payment key not set"); return; }
  const Stripe = (await import("stripe")).default;
  const stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as never });
  const me = await stripe.accounts.retrieve();
  check("provider account is the Owner's account, test key", me.id === "acct_1TTpKjEFKvOVcKUh");
  if (me.id !== "acct_1TTpKjEFKvOVcKUh") return;
  const list = await stripe.accounts.list({ limit: 50 });
  let target: (typeof list.data)[number] | undefined;
  for (const x of list.data) {
    if (!(x.type === "custom" && x.payouts_enabled && x.metadata?.["purpose"] && x.external_accounts?.data.some((e) => e.default_for_currency))) continue;
    const bal = await stripe.balance.retrieve({}, { stripeAccount: x.id });
    if ((bal.available.find((y) => y.currency === "usd")?.amount ?? 0) >= 0 && (bal.pending.find((y) => y.currency === "usd")?.amount ?? 0) >= 0) { target = x; if ((bal.available.find((y) => y.currency === "usd")?.amount ?? 0) >= 5000) break; }
  }
  if (!target) { console.log("BLOCKED  no ready test seller account with a clean balance"); return; }
  const original = { label: target.metadata!["seller_id"]!, interval: target.settings?.payouts?.schedule?.interval ?? "daily" };
  BUYER ??= await user("buyerb");
  const s = await seller("real", 100, target.id);
  const real = stripe as unknown as WithdrawalProvider;
  const d = (w = "real-" + crypto.randomUUID().slice(0, 6), p: WithdrawalProvider = real) => deps(w, p);
  let extra: string | null = null;
  try {
    await stripe.accounts.update(target.id, { metadata: { seller_id: s.id } });
    const w0 = await request(s, 2500);
    let r = await sendWithdrawal(w0, s.id, d());
    check("genuine account still on the provider's automatic schedule: nothing is sent", r.reason === "payout_schedule_not_manual", r);
    await stripe.accounts.update(target.id, { settings: { payouts: { schedule: { interval: "manual" } } } });
    const usdAvail = async () => (await stripe.balance.retrieve({}, { stripeAccount: target!.id })).available.find((x) => x.currency === "usd")?.amount ?? 0;
    if ((await usdAvail()) < 5000) {
      r = await sendWithdrawal(w0, s.id, d());
      check("provider balance does not cover it yet: held, nothing sent", r.outcome === "held" && /provider_/.test(r.reason ?? ""), r);
      // fund the test seller's provider balance the way a sale does (destination charge, test card that settles at once)
      const pi = await stripe.paymentIntents.create({ amount: 6000, currency: "usd", payment_method: "pm_card_bypassPending", confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, transfer_data: { destination: target.id }, metadata: { purpose: "launch_readiness_test", run: RUN } }, { idempotencyKey: `we-fund-${RUN}` });
      check("test sale charged (test record) with the seller's share placed in the seller's provider balance", pi.status === "succeeded" && pi.livemode === false);
      for (let i = 0; i < 10 && (await usdAvail()) < 5000; i++) await new Promise((ok) => setTimeout(ok, 3000));
    } else console.log("INFO  the test seller's provider balance already holds the earlier test sale's share");
    const avail = await usdAvail();
    check("the seller's provider balance covers the withdrawal", avail >= 5000, avail);
    const outs = await Promise.all(Array.from({ length: 4 }, () => sendWithdrawal(w0, s.id, d())));
    const atProvider = (await stripe.payouts.list({ limit: 100 }, { stripeAccount: target.id })).data.filter((p) => p.metadata?.["payout_request_id"] === w0);
    check("4 simultaneous senders against the real provider: exactly one test bank payout exists", atProvider.length === 1 && outs.filter((o) => o.outcome === "submitted" || o.outcome === "paid").length === 1, [outs.map((o) => o.outcome), atProvider.length]);
    const po = atProvider[0]!;
    check("it is a test bank payout of the exact amount to the seller's own bank destination; no platform transfer was made", po.livemode === false && po.amount === 2500 && po.currency === "usd" && po.object === "payout" && (await stripe.transfers.list({ destination: target.id, limit: 10, created: { gte: Math.floor(Date.now() / 1000) - 600 } })).data.every((t) => t.source_transaction != null), po.status);
    const again = await stripe.payouts.create({ amount: 2500, currency: "usd", destination: po.destination as string, method: "standard", metadata: { payout_request_id: w0, seller_id: s.id } }, { stripeAccount: target.id, idempotencyKey: `withdrawal:test:${w0}` });
    check("the provider itself returns the same payout for the same retry key", again.id === po.id);
    check("after the provider accepted it, the withdrawal is still not completed", (await reqRow(w0)).status === "processing" && (await exRow(w0))?.state === "submitted");
    // genuine app route: signed notice (simulated delivery) -> the app reads the payout back from the provider
    const secret = process.env["STRIPE_TEST_WEBHOOK_SECRET"];
    if (secret) {
      const post = async (body: string, sig: string) => fetch("http://localhost:8080/api/public/stripe/test-webhook", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": sig }, body });
      const body = JSON.stringify({ id: "evt_we" + RUN + "a", object: "event", type: "payout.paid", livemode: false, account: target.id, api_version: "2024-12-18.acacia", created: Math.floor(Date.now() / 1000), data: { object: { ...po, status: "paid" } } });
      const sig = await stripe.webhooks.generateTestHeaderStringAsync({ payload: body, secret });
      const badRes = await post(body, sig.replace(/v1=[0-9a-f]{6}/, "v1=000000"));
      check("app notice address refuses a notice with a wrong signature", badRes.status === 400 && (await reqRow(w0)).status === "processing", badRes.status);
      const res = await post(body, sig); const j = await res.json().catch(() => ({}));
      const now = (await stripe.payouts.retrieve(po.id, {}, { stripeAccount: target.id })).status;
      console.log(`INFO  signed notice said 'paid'; the provider's own status at that moment: ${now}; app answered ${res.status} ${JSON.stringify(j)}`);
      check("app notice address: a correctly signed 'paid' notice is applied only as far as the provider itself confirms", res.status === 200 && (now === "paid" ? (await reqRow(w0)).status === "completed" : (await reqRow(w0)).status === "processing"), [res.status, j, now]);
    } else console.log("SKIPPED  signed notice through the app (test signing secret not set)");
    // wait for the provider to confirm the bank payout by itself
    let status = po.status as string;
    for (let i = 0; i < 12 && status !== "paid" && status !== "failed"; i++) { await new Promise((ok) => setTimeout(ok, 5000)); await confirmWithdrawal(w0, d()); status = (await stripe.payouts.retrieve(po.id, {}, { stripeAccount: target.id })).status; }
    if (status === "paid") check("provider confirmed the test bank payout as paid: withdrawal completed, orders reduced by exactly the amount", (await reqRow(w0)).status === "completed" && (await allocated(w0)) === 2500 && (await available(s)) === 2500, [await reqRow(w0), await available(s)]);
    else console.log(`NOT REACHED  the provider had not confirmed the test bank payout within 60 seconds (status: ${status}); the withdrawal correctly stays 'on its way'`);
    const w1 = await request(s, await available(s));
    // genuine bank failure: a test bank destination that the provider documents as failing
    const ext = await stripe.accounts.createExternalAccount(target.id, { external_account: { object: "bank_account", country: "US", currency: "usd", routing_number: "110000000", account_number: "000111111116" } as never, default_for_currency: true });
    extra = ext.id;
    r = await sendWithdrawal(w1, s.id, d());
    const p1 = (await exRow(w1))?.provider_payout_id;
    check("second withdrawal accepted by the provider towards a test bank that rejects payouts", r.outcome === "submitted" && !!p1, r);
    let st1 = "pending";
    for (let i = 0; i < 12 && p1 && st1 !== "failed" && st1 !== "paid"; i++) { await new Promise((ok) => setTimeout(ok, 5000)); await runDueWithdrawals(d("real-pass"), 50); st1 = (await stripe.payouts.retrieve(p1, {}, { stripeAccount: target.id })).status; }
    const q1 = await reqRow(w1);
    if (st1 === "failed") check("provider reported the test bank payout as failed: withdrawal failed/returned and the amount is available again", q1.status === "failed" && ["failed", "returned"].includes((await exRow(w1))?.state ?? "") && (await allocated(w1)) === 0, [q1, await exRow(w1)]);
    else console.log(`NOT REACHED  the provider had not failed the payout within 60 seconds (status: ${st1}); record state: ${(await exRow(w1))?.state}`);
  } finally {
    // put the test seller account back as it was
    if (extra) { try { const acc = await stripe.accounts.retrieve(target.id); const keep = acc.external_accounts?.data.find((e) => e.id !== extra); if (keep) await stripe.accounts.updateExternalAccount(target.id, keep.id, { default_for_currency: true }); await stripe.accounts.deleteExternalAccount(target.id, extra); } catch (e) { console.log("CLEANUP NOTE  extra test bank destination not removed:", (e as Error).message); } }
    await stripe.accounts.update(target.id, { metadata: { seller_id: original.label }, settings: { payouts: { schedule: { interval: original.interval as never } } } }).catch((e) => console.log("CLEANUP NOTE", (e as Error).message));
    await sb.from("stripe_test_accounts" as never).delete().eq("seller_id", s.id);
    const back = await stripe.accounts.retrieve(target.id);
    check("test seller account restored to its earlier label and schedule", back.metadata?.["seller_id"] === original.label && back.settings?.payouts?.schedule?.interval === original.interval, [back.metadata, back.settings?.payouts?.schedule]);
  }
}

if (!process.argv.includes("--provider-only")) await partA();
if (process.argv.includes("--provider")) await partB();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
