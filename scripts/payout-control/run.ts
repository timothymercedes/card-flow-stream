/**
 * Payout control, the "never sent" correction and Owner alert reviews. ISOLATED draft backend only.
 *   Part A: database steps and server code against a scripted provider. No provider is contacted.
 *   Part B (--provider): the Owner's payment account in TEST mode (genuine test accounts; no real money).
 * Usage: bun scripts/payout-control/run.ts [--provider]
 */
import { createClient } from "@supabase/supabase-js";
import { applyManualSchedule, observeAccount, runPayoutControlMonitor, type ControlDeps, type ControlProvider, type SeenPayout } from "../../src/lib/payoutControl.server";
import { MANUAL_SCHEDULE, type ControlAccount } from "../../src/lib/payoutControl";
import { recordNotSent, reviewAlert, type EvidenceProvider } from "../../src/lib/withdrawalMonitor.server";

const URL_ = process.env["SUPABASE_URL"] ?? "";
if (!URL_.startsWith("http://127.0.0.1:")) { console.error("REFUSED: this test only runs against a draft's own local backend"); process.exit(2); }
const SRK = process.env["SUPABASE_SERVICE_ROLE_KEY"]!, PUB = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const sb = createClient(URL_, SRK, { auth: { persistSession: false } });
const RUN = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
const results: boolean[] = [];
function check(name: string, ok: unknown, got?: unknown) { results.push(!!ok); console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : `   [got ${JSON.stringify(got)?.slice(0, 400)}]`)); }
const must = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
const rpc = (fn: string, args: Record<string, unknown>, c = sb) => c.rpc(fn as never, args as never);
const t = (name: string) => sb.from(name as never);

async function user(tag: string) {
  const email = `pc-${RUN}-${tag}@example.com`, password = "Pc!" + crypto.randomUUID();
  const u = must(await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `pc${RUN}${tag}` } })).user!;
  const client = createClient(URL_, PUB, { auth: { persistSession: false } });
  must(await client.auth.signInWithPassword({ email, password }));
  return { id: u.id, client };
}
const acct = (id: string, seller: string | null, interval = "daily", dash = "express"): ControlAccount => ({ id, type: dash === "none" ? "custom" : dash === "full" ? "standard" : "express", country: "US", payouts_enabled: true,
  metadata: seller ? { seller_id: seller } : {}, controller: { stripe_dashboard: { type: dash } }, settings: { payouts: { schedule: { interval, delay_days: 2 } } } });

class Fake implements ControlProvider {
  accts = new Map<string, ControlAccount>(); pays = new Map<string, SeenPayout[]>(); updates: Array<{ id: string; params: unknown }> = [];
  accounts = {
    list: async () => ({ data: [...this.accts.values()], has_more: false }),
    retrieve: async (id: string) => { const a = this.accts.get(id); if (!a) throw new Error("no such account"); return a; },
    update: async (id: string, params: typeof MANUAL_SCHEDULE) => { this.updates.push({ id, params }); const a = this.accts.get(id)!; a.settings = { payouts: { schedule: { interval: params.settings.payouts.schedule.interval, delay_days: 2 } } }; return a; },
  };
  balance = { retrieve: async () => ({ available: [{ amount: 0, currency: "usd" }], pending: [{ amount: 0, currency: "usd" }] }) };
  payouts = { list: async (_p: unknown, o: { stripeAccount: string }) => ({ data: this.pays.get(o.stripeAccount) ?? [] }) };
}
const fake = new Fake();
const deps = (provider: ControlProvider = fake): ControlDeps => ({ db: sb as never, provider, mode: "test" });
const gate = async (seller: string) => must(await rpc("seller_payout_controlled", { _seller: seller, _environment: "test" })) as unknown as boolean;
const link = async (seller: string, account: string) => must(await t("stripe_test_accounts").insert({ seller_id: seller, stripe_account_id: account, charges_enabled: true, payouts_enabled: true, details_submitted: true, transfers_active: true, onboarding_status: "complete" } as never));
const controlEvents = async (account: string) => ((await t("seller_payout_control_events").select("event,alert,provider_payout_id,details").eq("provider_account_id", account).order("id")).data ?? []) as unknown as Array<{ event: string; alert: boolean; provider_payout_id: string | null }>;
const integrity = async (kind: string, account: string) => (((await t("financial_integrity_alerts").select("id,details").eq("kind", kind)).data ?? []) as unknown as Array<{ id: string; details: { account?: string } }>).filter((a) => a.details?.account === account);

let OWNER: Awaited<ReturnType<typeof user>>, MEMBER: Awaited<ReturnType<typeof user>>, BUYER: { id: string };

async function partA() {
  console.log("\n== A. Payout control rules with a scripted provider (no provider contacted) ==");
  MEMBER = await user("member"); BUYER = await user("buyer");
  // Only one Owner can exist; use this draft's Owner test account, signed in through a one-time link (no email is sent).
  const ownerId = ((await t("user_roles").select("user_id").eq("role", "owner").limit(1)).data as unknown as Array<{ user_id: string }>)[0]?.user_id;
  if (!ownerId) throw new Error("This draft has no Owner test account");
  const ownerEmail = must(await sb.auth.admin.getUserById(ownerId)).user!.email!;
  const linkData = must(await sb.auth.admin.generateLink({ type: "magiclink", email: ownerEmail }));
  const ownerClient = createClient(URL_, PUB, { auth: { persistSession: false } });
  must(await ownerClient.auth.verifyOtp({ token_hash: linkData.properties!.hashed_token, type: "magiclink" }));
  OWNER = { id: ownerId, client: ownerClient };

  // A1 status is decided by the records, from what the provider reports
  const s1 = await user("s1"); const a1 = `acct_pc${RUN}a1`; await link(s1.id, a1);
  check("a seller whose account was never checked cannot pass the gate", (await gate(s1.id)) === false);
  let r = await observeAccount(deps(), acct(a1, s1.id, "daily"), s1.id, "test");
  check("automatic daily schedule: recorded as not controlled, gate closed", r.status === "unsafe" && r.reasons.includes("schedule_not_manual") && (await gate(s1.id)) === false, r);
  r = await observeAccount(deps(), acct(a1, s1.id, "manual"), s1.id, "test");
  check("payouts on request: controlled, gate open", r.status === "controlled" && r.event === "restored" && (await gate(s1.id)) === true, r);
  const forced = await rpc("payout_control_observe", { _environment: "test", _account: a1, _seller: s1.id, _type: "express", _dashboard: "express", _country: "US", _interval: "weekly", _delay: 2, _payouts_enabled: true, _owner_matches: true, _available: 0, _pending: 0, _source: "caller" });
  check("drift back to an automatic schedule: alert raised, gate closed at once", (forced.data as { event?: string })?.event === "drift" && (await gate(s1.id)) === false && (await controlEvents(a1)).some((e) => e.event === "drift" && e.alert) && (await integrity("payout_control_drift", a1)).length === 1, forced.data);
  r = await observeAccount(deps(), acct(a1, s1.id, "manual"), s1.id, "test");
  check("set back to on request: restored, gate open again", r.event === "restored" && (await gate(s1.id)) === true);
  r = await observeAccount(deps(), acct(a1, s1.id, "manual"), s1.id, "test");
  check("an unchanged check adds no history", r.event === null && (await controlEvents(a1)).length === 4, await controlEvents(a1));

  // A2 other unsafe reasons
  const s2 = await user("s2"); const a2 = `acct_pc${RUN}a2`; await link(s2.id, a2);
  r = await observeAccount(deps(), acct(a2, "someone-else", "manual"), s2.id, "test");
  check("account labelled for another seller: not controlled even on request", r.status === "unsafe" && r.reasons.includes("owner_not_confirmed") && (await gate(s2.id)) === false, r);
  r = await observeAccount(deps(), acct(a2, s2.id, "manual", "full"), s2.id, "test");
  check("seller with the provider's full dashboard: not controlled (the seller can start payouts)", r.status === "unsafe" && r.reasons.includes("seller_controls_payouts"), r);
  r = await observeAccount(deps(), acct(`acct_pc${RUN}orph`, null, "manual"), null, "test");
  check("an account with no seller on record is never controlled", r.status === "unsafe");
  // A3 second account, stale check
  const a1b = `acct_pc${RUN}a1b`;
  await observeAccount(deps(), acct(a1b, s1.id, "daily"), s1.id, "test");
  check("a seller with one controlled and one automatic account cannot pass", (await gate(s1.id)) === false);
  await observeAccount(deps(), acct(a1b, s1.id, "manual"), s1.id, "test");
  check("both on request: passes", (await gate(s1.id)) === true);
  must(await t("seller_payout_control").update({ observed_at: new Date(Date.now() - 37 * 3600000).toISOString() } as never).eq("provider_account_id", a1b));
  check("a check older than 36 hours no longer passes (fails closed)", (await gate(s1.id)) === false);
  await observeAccount(deps(), acct(a1b, s1.id, "manual"), s1.id, "test");
  check("the same seller's test record says nothing about real accounts", (must(await rpc("seller_payout_controlled", { _seller: s1.id, _environment: "live" })) as unknown as boolean) === false);

  // A4 bank payouts PullBid Live did not request
  const since = ((await t("seller_payout_control").select("controlled_since").eq("provider_account_id", a1).single()).data as unknown as { controlled_since: string }).controlled_since;
  const seen = async (id: string, created: Date, amount = 4200, automatic = true) => must(await rpc("payout_control_seen_payout", { _environment: "test", _account: a1, _payout_id: id, _amount_cents: amount, _automatic: automatic, _method: "standard", _status: "paid", _created: created.toISOString() })) as unknown as string;
  check("a payout from before the account came under control is not an alert", (await seen(`po_pc${RUN}old`, new Date(new Date(since).getTime() - 60000))) === "before_control");
  check("a payout PullBid Live did not request, after control began: alert", (await seen(`po_pc${RUN}auto`, new Date())) === "unexpected" && (await integrity("payout_not_requested_by_app", a1)).length === 1);
  check("seen again: recorded once only", (await seen(`po_pc${RUN}auto`, new Date())) === "already_recorded" && (await controlEvents(a1)).filter((e) => e.event === "unexpected_payout").length === 1);
  check("an instant payout is flagged the same way", (await seen(`po_pc${RUN}inst`, new Date(), 900, false)) === "unexpected");

  // A5 permanence and access
  const ev = ((await t("seller_payout_control_events").select("id").eq("provider_account_id", a1).limit(1)).data as unknown as Array<{ id: number }>)[0]!;
  check("payout control history cannot be edited or removed, even by the server", !!(await t("seller_payout_control_events").update({ alert: false } as never).eq("id", ev.id)).error && !!(await t("seller_payout_control_events").delete().eq("id", ev.id)).error);
  const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
  const memberRows = (await MEMBER.client.from("seller_payout_control" as never).select("provider_account_id")).data ?? [];
  const sellerRows = (await s1.client.from("seller_payout_control" as never).select("provider_account_id")).data ?? [];
  const ownerRows = (await OWNER.client.from("seller_payout_control" as never).select("provider_account_id")).data ?? [];
  check("only the Owner can read payout control records", memberRows.length === 0 && sellerRows.length === 0 && ((await anon.from("seller_payout_control" as never).select("provider_account_id")).data ?? []).length === 0 && ownerRows.length >= 3, [memberRows.length, sellerRows.length, ownerRows.length]);
  const fns: Array<[string, Record<string, unknown>]> = [
    ["payout_control_observe", { _environment: "test", _account: a1, _seller: s1.id, _type: "express", _dashboard: "express", _country: "US", _interval: "manual", _delay: 2, _payouts_enabled: true, _owner_matches: true, _available: 0, _pending: 0, _source: "x" }],
    ["seller_payout_controlled", { _seller: s1.id, _environment: "test" }],
    ["payout_control_seen_payout", { _environment: "test", _account: a1, _payout_id: "po_x1", _amount_cents: 1, _automatic: true, _method: "standard", _status: "paid", _created: new Date().toISOString() }],
    ["withdrawal_record_not_sent", { _id: crypto.randomUUID(), _actor: OWNER.id, _reason: "attempt by a browser", _evidence: {} }],
    ["withdrawal_alert_review", { _actor: OWNER.id, _source: "control", _ref: "1", _note: "attempt" }],
  ];
  let refused = 0;
  for (const [fn, args] of fns) for (const c of [anon, MEMBER.client, OWNER.client]) if ((await rpc(fn, args, c as never)).error) refused++;
  check("no browser (visitor, member or even the Owner's) can run the payout control steps directly", refused === fns.length * 3, refused);

  // A6 the monitor pass and the one change it can make
  const s3 = await user("s3"); const a3 = `acct_pc${RUN}a3`; await link(s3.id, a3);
  fake.accts.set(a1, acct(a1, s1.id, "manual")); fake.accts.set(a3, acct(a3, s3.id, "daily")); fake.accts.set(`acct_pc${RUN}x`, acct(`acct_pc${RUN}x`, null, "daily", "none"));
  fake.pays.set(a1, [{ id: `po_pc${RUN}mon`, amount: 777, automatic: true, method: "standard", status: "paid", created: Math.floor(Date.now() / 1000) }]);
  const m = await runPayoutControlMonitor(deps());
  check("one monitor pass: three accounts read, one controlled, two not, the unrequested payout found, linked accounts missing at the provider counted", m.accounts === 3 && m.controlled === 1 && m.unsafe === 2 && m.unexpectedPayouts === 1 && m.linkedButMissing >= 1 && m.errors === 0 && fake.updates.length === 0, m);
  check("the monitor changes nothing at the provider", fake.updates.length === 0);
  let msg = await applyManualSchedule(deps(), a3, false).then(() => "changed", (e) => (e as Error).message);
  check("setting a schedule is refused while payout control is not released", /not released/.test(msg) && fake.updates.length === 0, msg);
  const res = await applyManualSchedule(deps(), a3, true);
  check("released: the account is set to pay out on request (one change, nothing else) and the gate opens", res.status === "controlled" && fake.updates.length === 1 && JSON.stringify(fake.updates[0]?.params) === JSON.stringify(MANUAL_SCHEDULE) && (await gate(s3.id)) === true && (await controlEvents(a3)).some((e) => e.event === "schedule_set"), [res, fake.updates]);
  await applyManualSchedule(deps(), a3, true);
  check("already on request: no second change is sent", fake.updates.length === 1);
  const sf = await user("sf"); const af = `acct_pc${RUN}af`; await link(sf.id, af); fake.accts.set(af, acct(af, sf.id, "daily", "full"));
  msg = await applyManualSchedule(deps(), af, true).then(() => "changed", (e) => (e as Error).message);
  check("an account whose seller has the full provider dashboard is never changed", /cannot control/.test(msg) && fake.updates.length === 1, msg);
  const sm = await user("sm"); const am = `acct_pc${RUN}am`; await link(sm.id, am); fake.accts.set(am, acct(am, "another", "daily"));
  msg = await applyManualSchedule(deps(), am, true).then(() => "changed", (e) => (e as Error).message);
  check("an account not confirmed as the seller's is never changed", /not confirmed/.test(msg) && fake.updates.length === 1, msg);

  console.log("\n== A. 'Never sent' correction, rehearsed on a copy of the stuck record's shape ==");
  // Shape of the real one: in progress, no provider reference, no sending record.
  const sk = await user("stuck"); const ak = `acct_pc${RUN}stuck`; await link(sk.id, ak);
  must(await t("stripe_accounts").insert({ seller_id: sk.id, stripe_account_id: `acct_fixtureonly${RUN}k`, charges_enabled: true, payouts_enabled: true, details_submitted: true } as never));
  const st = await t("seller_trust").upsert({ user_id: sk.id, manual_override_pct: 50 } as never, { onConflict: "user_id" }); if (st.error) throw new Error(st.error.message);
  const o = must(await sb.from("orders").insert({ buyer_id: BUYER.id, seller_id: sk.id, title: `PC ${RUN}`, amount: 100, ship_name: "T", ship_address: "1 Test St", ship_city: "Testville", ship_zip: "10001" } as never).select("id").single()) as unknown as { id: string };
  must(await sb.from("orders").update({ payment_status: "paid", seller_payout_amount: 100, carrier_delivered_at: "2026-12-01T00:00:00Z", payout_eligible_at: "2026-12-01T04:00:00Z" } as never).eq("id", o.id));
  const available = async () => Number(((await t("v_seller_available_balance").select("available_cents").eq("seller_id", sk.id).maybeSingle()).data as { available_cents?: number } | null)?.available_cents ?? 0);
  const before = await available();
  const wouldAccept = async (cents: number) => { const q = await rpc("seller_request_withdrawal", { _seller: sk.id, _amount_cents: cents, _key: crypto.randomUUID() }); if (q.error) return false; must(await sb.from("payout_requests").update({ status: "canceled" } as never).eq("id", (q.data as unknown as { id: string }).id)); return true; };
  const wid = (must(await rpc("seller_request_withdrawal", { _seller: sk.id, _amount_cents: 950, _key: crypto.randomUUID() })) as unknown as { id: string }).id;
  must(await rpc("claim_payout", { _id: wid }));
  const row = async (id = wid) => must(await sb.from("payout_requests").select("status,failure_reason,stripe_transfer_id,amount_cents,requested_at" as never).eq("id", id).single()) as unknown as { status: string; failure_reason: string | null; stripe_transfer_id: string | null; amount_cents: number; requested_at: string };
  const original = await row();
  check("fixture: $9.50 in progress with no provider reference and no sending record; the amount is reserved", original.status === "processing" && !original.stripe_transfer_id && before === 5000 && (await wouldAccept(4500)) === false, [original, before]);
  const ledgerBefore = ((await t("payout_ledger_events").select("id").eq("seller_id", sk.id)).data ?? []).length;
  const good = { checked_at: new Date().toISOString(), environment: "test", provider_account: ak, payouts_found: 0, transfers_found: 0 };
  const direct = (actor: string, reason: string, evidence: Record<string, unknown> | null) => rpc("withdrawal_record_not_sent", { _id: wid, _actor: actor, _reason: reason, _evidence: evidence });
  check("an ordinary member cannot record the correction", /Only the Owner/.test((await direct(MEMBER.id, "never sent; refunded sale", good)).error?.message ?? ""));
  check("refused without provider evidence", /evidence/.test((await direct(OWNER.id, "never sent; refunded sale", null)).error?.message ?? "") && /evidence/.test((await direct(OWNER.id, "never sent; refunded sale", { checked_at: good.checked_at })).error?.message ?? ""));
  check("refused when the evidence shows a payout or a transfer", /evidence/.test((await direct(OWNER.id, "never sent; refunded sale", { ...good, payouts_found: 1 })).error?.message ?? "") && /evidence/.test((await direct(OWNER.id, "never sent; refunded sale", { ...good, transfers_found: 2 })).error?.message ?? ""));
  check("refused when the evidence is older than 15 minutes", /too old/.test((await direct(OWNER.id, "never sent; refunded sale", { ...good, checked_at: new Date(Date.now() - 16 * 60000).toISOString() })).error?.message ?? ""));
  check("refused without a written reason", /reason/.test((await direct(OWNER.id, "short", good)).error?.message ?? ""));
  check("after every refusal the record is untouched", (await row()).status === "processing" && (await wouldAccept(4500)) === false);

  // through the server code, which gathers the evidence itself
  const evid = (payouts: Array<{ id: string; amount: number; metadata?: Record<string, string> }>, transfers: Array<{ id: string; amount: number; metadata?: Record<string, string> }>, more = false, down = false): EvidenceProvider => ({
    payouts: { list: async () => { if (down) throw new Error("down"); return { data: payouts, has_more: more }; } }, transfers: { list: async () => ({ data: transfers, has_more: false }) },
    balance: { retrieve: async () => ({ available: [{ amount: 0, currency: "usd" }], pending: [{ amount: 0, currency: "usd" }] }) } });
  const viaServer = (p: EvidenceProvider, actor = OWNER.id, id = wid) => recordNotSent(id, actor, "Never sent; the sale behind it was refunded", { db: sb, provider: p, mode: "test" });
  let out = await viaServer(evid([{ id: "po_a", amount: 950 }], []));
  check("provider shows a bank payout of the same amount: refused, nothing changed", !out.ok && (await row()).status === "processing", out);
  out = await viaServer(evid([], [{ id: "tr_a", amount: 120, metadata: { payout_request_id: wid } }]));
  check("provider shows a transfer naming this withdrawal: refused", !out.ok && (await row()).status === "processing", out);
  out = await viaServer(evid([], [], true));
  check("provider search incomplete: refused", !out.ok && (await row()).status === "processing", out);
  out = await viaServer(evid([], [], false, true));
  check("provider unreachable: refused", !out.ok && (await row()).status === "processing", out);
  out = await viaServer(evid([{ id: "po_real", amount: 180 }], [{ id: "tr_1", amount: 3556 }, { id: "tr_2", amount: 200 }]), MEMBER.id);
  check("a member calling the server code is refused by the records", !out.ok && (await row()).status === "processing", out);
  // the real one's provider picture: one $1.80 automatic payout, transfers of $35.56 and $2.00, none of $9.50
  out = await viaServer(evid([{ id: "po_real", amount: 180 }], [{ id: "tr_1", amount: 3556 }, { id: "tr_2", amount: 200 }]));
  const after = await row();
  const hist = ((await t("payout_execution_events").select("event,from_state,to_state,details,alert").eq("payout_request_id", wid)).data ?? []) as unknown as Array<{ event: string; from_state: string; to_state: string; details: { original_record?: { status?: string; amount_cents?: number }; money_moved?: boolean; actor?: string; evidence?: { payouts_checked?: number; transfers_checked?: number; payouts_found?: number } } }>;
  check("with clean provider evidence the Owner's correction is recorded: not sent, with the reason", out.ok && after.status === "failed" && /^Not sent: Never sent/.test(after.failure_reason ?? "") && after.stripe_transfer_id === null, [out, after]);
  check("the original record is kept in the permanent history with the evidence and who recorded it", hist.length === 1 && hist[0]?.event === "recorded_not_sent" && hist[0]?.from_state === "processing" && hist[0]?.details.original_record?.status === "processing" && hist[0]?.details.original_record?.amount_cents === 950 && hist[0]?.details.actor === OWNER.id && hist[0]?.details.evidence?.payouts_checked === 1 && hist[0]?.details.evidence?.transfers_checked === 2, hist);
  check("the record itself still exists with its amount and date unchanged", after.amount_cents === 950 && after.requested_at === original.requested_at);
  check("no money moved: nothing sent, no earnings taken, and the reserved $9.50 is available to the seller again", hist[0]?.details.money_moved === false && ((await t("payout_ledger_events").select("id").eq("seller_id", sk.id)).data ?? []).length === ledgerBefore && (await available()) === before && (await wouldAccept(4500)) === true && ((await t("payout_executions").select("payout_request_id").eq("payout_request_id", wid)).data ?? []).length === 0);
  out = await viaServer(evid([], []));
  check("repeating it changes nothing and adds no second history entry", out.ok && /Already/.test(out.message) && ((await t("payout_execution_events").select("id").eq("payout_request_id", wid)).data ?? []).length === 1, out);
  check("the history entry cannot be edited or removed", !!(await t("payout_execution_events").update({ event: "x" } as never).eq("payout_request_id", wid)).error && !!(await t("payout_execution_events").delete().eq("payout_request_id", wid)).error);
  // records that must never be corrected this way
  const w2 = (must(await rpc("seller_request_withdrawal", { _seller: sk.id, _amount_cents: 500, _key: crypto.randomUUID() })) as unknown as { id: string }).id;
  must(await rpc("withdrawal_begin", { _id: w2, _environment: "test", _account: ak, _destination: "ba_fx1", _last4: "6789", _currency: "usd", _worker: "test-worker" }));
  out = await viaServer(evid([], []), OWNER.id, w2);
  check("a withdrawal that has a sending record cannot be recorded as not sent", !out.ok && /sending record/.test(out.message) && (await row(w2)).status === "processing", out);
  out = await recordNotSent(crypto.randomUUID(), OWNER.id, "Never sent; the sale behind it was refunded", { db: sb, provider: evid([], []), mode: "test" });
  check("an unknown withdrawal is refused", !out.ok);

  console.log("\n== A. Owner alert reviews ==");
  const alertEv = ((await t("seller_payout_control_events").select("id").eq("alert", true).eq("provider_account_id", a1).limit(1)).data as unknown as Array<{ id: number }>)[0]!;
  check("a member cannot review an alert", !(await reviewAlert(MEMBER.id, "control", String(alertEv.id), "looked at it")).ok);
  check("the Owner's review is recorded and the alert itself is kept", (await reviewAlert(OWNER.id, "control", String(alertEv.id), "Test drift, expected")).ok && (await controlEvents(a1)).some((e) => e.alert) && ((await t("withdrawal_alert_reviews").select("id").eq("ref", String(alertEv.id))).data ?? []).length === 1);
  check("a review cannot be edited or removed", !!(await t("withdrawal_alert_reviews").update({ note: "changed" } as never).eq("ref", String(alertEv.id))).error && !!(await t("withdrawal_alert_reviews").delete().eq("ref", String(alertEv.id))).error);
}

async function partB() {
  console.log("\n== B. Genuine TEST-mode accounts on the Owner's payment account (no real money) ==");
  const key = process.env["STRIPE_TEST_SECRET_KEY"] ?? "";
  if (!/^(sk|rk)_test_/.test(key)) { console.log("BLOCKED  test payment key not set"); return; }
  const Stripe = (await import("stripe")).default;
  const stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as never });
  const me = await stripe.accounts.retrieve();
  check("provider account is the Owner's account, test key", me.id === "acct_1TTpKjEFKvOVcKUh");
  if (me.id !== "acct_1TTpKjEFKvOVcKUh") return;
  const real = stripe as unknown as ControlProvider;
  const d = deps(real);
  // B1 a new seller account can start on request from its first day (the shape the app creates: Express)
  const fresh = await user("fresh");
  const created = await stripe.accounts.create({ type: "express", capabilities: { card_payments: { requested: true }, transfers: { requested: true } }, metadata: { seller_id: fresh.id, purpose: "payout-control-check" }, settings: { payouts: { schedule: { interval: "manual" } } } });
  try {
    await link(fresh.id, created.id);
    const back = await stripe.accounts.retrieve(created.id);
    check("a new Express seller account created on request reads back as on request at the provider", back.settings?.payouts?.schedule?.interval === "manual" && back.controller?.stripe_dashboard?.type === "express", back.settings?.payouts?.schedule);
    const r = await observeAccount(d, back as unknown as ControlAccount, fresh.id, "test");
    check("…and is recorded as controlled", r.status === "controlled", r);
  } finally { await stripe.accounts.del(created.id).catch((e) => console.log("CLEANUP NOTE", (e as Error).message)); await t("stripe_test_accounts").delete().eq("seller_id", fresh.id); }

  // B2 an existing ready test seller account: set, drift, detect, restore
  const list = await stripe.accounts.list({ limit: 50 });
  let target: (typeof list.data)[number] | undefined; let avail = 0;
  for (const x of list.data) {
    if (!(x.type === "custom" && x.payouts_enabled && x.metadata?.["purpose"])) continue;
    const bal = await stripe.balance.retrieve({}, { stripeAccount: x.id });
    const a = bal.available.find((y) => y.currency === "usd")?.amount ?? 0;
    if (a >= 200) { target = x; avail = a; break; }
  }
  if (!target) { console.log("BLOCKED  no ready test seller account with a test balance"); return; }
  const original = { label: target.metadata!["seller_id"]!, interval: target.settings?.payouts?.schedule?.interval ?? "daily" };
  const s = await user("real");
  try {
    await link(s.id, target.id);
    await stripe.accounts.update(target.id, { metadata: { seller_id: s.id } });
    let r = await observeAccount(d, await stripe.accounts.retrieve(target.id) as unknown as ControlAccount, s.id, "test");
    check("genuine test account on the provider's automatic daily schedule: not controlled, gate closed", r.status === "unsafe" && (await gate(s.id)) === false, r);
    const set = await applyManualSchedule(d, target.id, true);
    check("set to on request through the app's own step: the provider reads on request, gate open", set.status === "controlled" && (await stripe.accounts.retrieve(target.id)).settings?.payouts?.schedule?.interval === "manual" && (await gate(s.id)) === true, set);
    // someone changes it back at the provider
    await stripe.accounts.update(target.id, { settings: { payouts: { schedule: { interval: "daily" } } } });
    let m = await runPayoutControlMonitor(d);
    check("the schedule is changed back at the provider: the next monitor pass raises a drift alert and closes the gate", m.drift === 1 && (await gate(s.id)) === false && (await integrity("payout_control_drift", target.id)).length === 1, m);
    await applyManualSchedule(d, target.id, true);
    check("set on request again: restored", (await gate(s.id)) === true);
    // a bank payout made outside PullBid Live's withdrawal sender (what an instant or dashboard payout would look like)
    const outside = await stripe.payouts.create({ amount: 100, currency: "usd", metadata: { note: "payout-control bypass check" } }, { stripeAccount: target.id });
    m = await runPayoutControlMonitor(d);
    check("a genuine test bank payout made outside the withdrawal sender is found and alerted", m.unexpectedPayouts === 1 && (await controlEvents(target.id)).some((e) => e.event === "unexpected_payout" && e.provider_payout_id === outside.id) && (await integrity("payout_not_requested_by_app", target.id)).length === 1, m);
    m = await runPayoutControlMonitor(d);
    check("the next pass does not alert twice", m.unexpectedPayouts === 0 && (await integrity("payout_not_requested_by_app", target.id)).length === 1, m);
    const bal = await stripe.balance.retrieve({}, { stripeAccount: target.id });
    check("on request, the provider left the rest of the test balance in place", (bal.available.find((y) => y.currency === "usd")?.amount ?? 0) === avail - 100, [avail, bal.available]);
  } finally {
    await stripe.accounts.update(target.id, { metadata: { seller_id: original.label }, settings: { payouts: { schedule: { interval: original.interval as never } } } }).catch((e) => console.log("CLEANUP NOTE", (e as Error).message));
    await t("stripe_test_accounts").delete().eq("seller_id", s.id);
    const back = await stripe.accounts.retrieve(target.id);
    check("test seller account restored to its earlier label and schedule", back.metadata?.["seller_id"] === original.label && back.settings?.payouts?.schedule?.interval === original.interval, [back.metadata, back.settings?.payouts?.schedule]);
  }
}

if (!process.argv.includes("--provider-only")) await partA();
if (process.argv.includes("--provider")) await partB();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
