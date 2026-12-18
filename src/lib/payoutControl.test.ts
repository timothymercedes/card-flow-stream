import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assessPayoutControl, holdingLimitDays, payoutControlEnforced, rolloutPlan, type ControlAccount } from "./payoutControl";
import { PRODUCTION_BACKEND_REF } from "./teamTestEnvironment";
import { monitorActions, monitorFlags, monitorState, notSentEvidence, type MonitorWithdrawalInput } from "./withdrawalMonitor";

const acct = (o: Partial<ControlAccount> & { interval?: string; dash?: string } = {}): ControlAccount => ({
  id: "acct_1TestAAAA", type: "express", country: "US", payouts_enabled: true, metadata: { seller_id: "s1" },
  controller: { stripe_dashboard: { type: o.dash ?? "express" } }, settings: { payouts: { schedule: { interval: o.interval ?? "manual" } } }, ...o,
});
const PROD = `https://${PRODUCTION_BACKEND_REF}.supabase.co`;
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("payout control", () => {
  it("an account is controlled only when it pays out on request, belongs to the seller and the seller has no full dashboard", () => {
    expect(assessPayoutControl(acct(), "s1").status).toBe("controlled");
    for (const interval of ["daily", "weekly", "monthly"]) expect(assessPayoutControl(acct({ interval }), "s1").reasons).toContain("schedule_not_manual");
    expect(assessPayoutControl(acct(), "someone-else").reasons).toContain("owner_not_confirmed");
    expect(assessPayoutControl(acct(), null).status).toBe("unsafe");
    const full = assessPayoutControl(acct({ dash: "full" }), "s1");
    expect(full.reasons).toContain("seller_controls_payouts");
    expect(full.platformCanSetSchedule).toBe(false);
    expect(assessPayoutControl({ id: "acct_1x", metadata: { seller_id: "s1" } }, "s1").status).toBe("unsafe");
  });
  it("is enforced on real accounts only with the Owner's setting, and in test mode only on isolated records", () => {
    expect(payoutControlEnforced({ mode: "live", released: undefined, backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "live", released: "TRUE", backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "live", released: "true", backendUrl: PROD })).toBe(true);
    expect(payoutControlEnforced({ mode: "test", released: "true", backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "test", released: undefined, backendUrl: "http://127.0.0.1:8001" })).toBe(true);
    expect(payoutControlEnforced({ mode: null, released: "true", backendUrl: undefined })).toBe(false);
  });
  it("uses the provider's holding limits by country", () => {
    expect(holdingLimitDays("US")).toBe(730); expect(holdingLimitDays("TH")).toBe(10); expect(holdingLimitDays("GB")).toBe(90); expect(holdingLimitDays(null)).toBe(90);
  });
  it("plans a change only where it can be enforced and never while a payout is on its way", () => {
    const plan = rolloutPlan([
      { account: acct({ interval: "daily" }), linkedSellerId: "s1", availableCents: 0, pendingCents: 0, payoutsInFlight: 0 },
      { account: acct({ interval: "daily", dash: "full" }), linkedSellerId: "s1", availableCents: 0, pendingCents: 0, payoutsInFlight: 0 },
      { account: acct({ interval: "daily" }), linkedSellerId: null, availableCents: 500, pendingCents: 0, payoutsInFlight: 1 },
      { account: acct(), linkedSellerId: "s1", availableCents: 1200, pendingCents: 300, payoutsInFlight: 0 },
    ]);
    expect(plan.map((p) => p.action)).toEqual(["set_manual", "cannot_enforce", "confirm_owner_first", "already_manual"]);
    expect(plan[2]?.fundsNote).toMatch(/Wait for the bank payout/);
    expect(plan[3]?.fundsNote).toContain("15.00");
  });
  it("only ever sends one change to the provider, and gates every sale path", () => {
    const server = read("./payoutControl.server.ts");
    expect(server.match(/accounts\.update\(/g)?.length).toBe(1);
    expect(server).toContain("accounts.update(accountId, MANUAL_SCHEDULE)");
    expect(server).not.toMatch(/payouts\.create|transfers\.create|accounts\.del/);
    for (const f of ["./auctionCharge.functions.ts", "./offers.functions.ts", "./createOffer.functions.ts", "./stripe-connect.functions.ts"]) expect(read(f), f).toContain("assertSellerPayoutControlled(");
    expect(read("./offers.functions.ts")).not.toContain("getStripeClientForCharge()");
  });
});

const w = (o: Partial<MonitorWithdrawalInput> = {}): MonitorWithdrawalInput => ({ id: "w1", sellerId: "s1", seller: "sam", amountCents: 950, status: "processing", requestedAt: "2026-05-22T05:56:00Z", updatedAt: "2026-05-22T05:56:00Z",
  failureReason: null, providerRef: null, reversedAt: null, sending: null, ...o });
const sending = (state: string, o = {}) => ({ state, providerPayoutId: "po_1", providerStatus: null, account: "acct_1", destinationLast4: "4819", environment: "test", amountCents: 950, attempts: 1, lastError: null, retryKey: "k", startedAt: "2026-12-12T00:00:00Z", submittedAt: null, paidAt: null, failedAt: null, returnedAt: null, ...o });
const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("withdrawal monitoring", () => {
  it("never shows a withdrawal as paid without the bank confirmation", () => {
    expect(monitorState(w({ status: "completed", providerRef: "tr_x" }))).toBe("needs_review");
    expect(monitorFlags(w({ status: "completed", providerRef: "tr_x" }), NOW)).toContain("completed_without_bank_confirmation");
    expect(monitorState(w({ status: "completed", sending: sending("paid") }))).toBe("paid");
    expect(monitorState(w({ status: "processing", sending: sending("submitted") }))).toBe("on_its_way");
  });
  it("flags the stuck kind of record and offers only the safe correction", () => {
    const stuck = w();
    expect(monitorState(stuck)).toBe("no_sending_record");
    expect(monitorFlags(stuck, NOW)).toContain("in_progress_without_sending_record");
    expect(monitorActions(stuck, true)).toEqual(["record_not_sent"]);
    expect(monitorActions(stuck, false)).toEqual([]);
    expect(monitorActions(w({ sending: sending("submitted") }), true)).toEqual(["check_with_provider"]);
    expect(monitorActions(w({ providerRef: "po_9" }), true)).toEqual([]);
    expect(monitorActions(w({ status: "completed", sending: sending("paid") }), true)).toEqual(["check_with_provider"]);
  });
  it("flags amount, age and reference mismatches", () => {
    expect(monitorFlags(w({ sending: sending("submitted", { amountCents: 900, submittedAt: "2026-12-01T00:00:00Z" }) }), NOW)).toEqual(expect.arrayContaining(["amount_mismatch", "awaiting_bank_over_seven_days"]));
    expect(monitorFlags(w({ status: "completed", providerRef: "po_2", sending: sending("paid") }), NOW)).toContain("provider_reference_mismatch");
    expect(monitorFlags(w({ sending: sending("sending", { attempts: 5 }) }), NOW)).toEqual(expect.arrayContaining(["sending_over_one_hour", "repeated_attempts"]));
  });
  it("counts as evidence only a search that found no payout or transfer of that amount or naming the withdrawal", () => {
    const base = { withdrawalId: "w1", amountCents: 950, environment: "live", account: "acct_1", searchedFrom: "x", checkedAt: "y", balanceCents: 0 };
    expect(notSentEvidence({ ...base, payouts: [{ id: "po_a", amount: 180 }], transfers: [{ id: "tr_a", amount: 3556 }, { id: "tr_b", amount: 200 }] })).toMatchObject({ payouts_found: 0, transfers_found: 0, payouts_checked: 1, transfers_checked: 2 });
    expect(notSentEvidence({ ...base, payouts: [{ id: "po_a", amount: 950 }], transfers: [] }).payouts_found).toBe(1);
    expect(notSentEvidence({ ...base, payouts: [], transfers: [{ id: "tr_a", amount: 100, metadata: { payout_request_id: "w1" } }] }).transfers_found).toBe(1);
  });
  it("has no way to mark a withdrawal paid by hand", () => {
    const src = read("./withdrawalMonitor.functions.ts") + read("./withdrawalMonitor.server.ts") + read("../routes/admin_.owner.withdrawals.tsx");
    expect(src).not.toMatch(/complete_payout|withdrawal_apply_provider_state|payouts\.create|transfers\.create/);
    expect(read("./withdrawalMonitor.functions.ts").match(/isOwner\(context\.userId\)/g)?.length).toBe(4);
  });
});

describe("automatic payouts on request for every seller account", () => {
  const seller = "11111111-1111-4111-8111-111111111111";
  const acct = (id: string, interval: string, extra: Partial<ControlAccount> = {}): ControlAccount =>
    ({ id, type: "express", country: "US", payouts_enabled: true, metadata: { seller_id: seller }, settings: { payouts: { schedule: { interval } } }, ...extra }) as ControlAccount;
  function world(accounts: ControlAccount[], payouts: Record<string, Array<{ id: string; amount: number; status: string; created: number }>> = {}, storedReady: boolean | null = null) {
    const updates: string[] = [], notes: string[] = [], saved: Array<{ table: string; patch: Record<string, unknown> }> = [];
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const deps = {
      mode: "test" as const,
      db: {
        rpc: async (fn: string, args?: Record<string, unknown>) => {
          if (fn === "payout_control_note") notes.push(String(args?.["_account"]));
          if (fn === "payout_control_observe") return { data: { status: args?.["_interval"] === "manual" && args?.["_owner_matches"] ? "controlled" : "unsafe", reasons: [], event: null }, error: null };
          return { data: "before_control", error: null };
        },
        from: (table: string) => ({ update: (patch: Record<string, unknown>) => { saved.push({ table, patch }); return { eq: () => ({ eq: async () => ({ error: null }), error: null }) }; },
          select: () => ({ limit: async () => ({ data: accounts.filter((a) => a.metadata?.["seller_id"]).map((a) => ({ seller_id: seller, stripe_account_id: a.id, ...(storedReady === null ? { charges_enabled: (a as { charges_enabled?: boolean }).charges_enabled === true, payouts_enabled: a.payouts_enabled === true, details_submitted: (a as { details_submitted?: boolean }).details_submitted === true } : { charges_enabled: storedReady, payouts_enabled: storedReady, details_submitted: storedReady }) })) }),
          eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: byId.get(id)?.metadata?.["seller_id"] ? { seller_id: seller } : null }) }) }) }),
      },
      provider: {
        accounts: {
          list: async () => ({ data: [...byId.values()], has_more: false }),
          retrieve: async (id: string) => byId.get(id)!,
          update: async (id: string) => { updates.push(id); const next = { ...byId.get(id)!, settings: { payouts: { schedule: { interval: "manual" } } } } as ControlAccount; byId.set(id, next); return next; },
        },
        balance: { retrieve: async () => ({ available: [], pending: [] }) },
        payouts: { list: async (p: { status?: string }, o: { stripeAccount: string }) => ({ data: (payouts[o.stripeAccount] ?? []).filter((x) => !p.status || p.status === "in_transit" || x.status === p.status) }) },
      },
    };
    return { deps, updates, notes, saved };
  }

  it("brings a seller's stored readiness up to date when the provider enabled them without a notice arriving", async () => {
    const { runPayoutControlMonitor } = await import("./payoutControl.server");
    const ready = acct("acct_1Ready", "manual", { charges_enabled: true, details_submitted: true, capabilities: { transfers: "active" } } as never);
    const stale = world([ready], {}, false);
    const r = await runPayoutControlMonitor(stale.deps as never, 3, false);
    expect(r.readinessUpdated).toBe(1);
    expect(stale.saved.find((x) => x.table === "stripe_test_accounts")?.patch).toMatchObject({ charges_enabled: true, payouts_enabled: true, details_submitted: true });
    expect(stale.updates).toEqual([]); // records only: nothing is sent to the provider
    const current = world([ready]);
    expect((await runPayoutControlMonitor(current.deps as never, 3, false)).readinessUpdated).toBe(0);
    expect(current.saved).toEqual([]);
  });
  it("changes nothing at the provider while payout control is not released", async () => {
    const { runPayoutControlMonitor, observeAndCorrectById } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily")]);
    const r = await runPayoutControlMonitor(w.deps as never, 3, false);
    await observeAndCorrectById(w.deps as never, "acct_daily", "notice", false);
    expect(w.updates).toEqual([]);
    expect(r).toMatchObject({ accounts: 1, unsafe: 1, setToOnRequest: 0 });
  });

  it("once released, sets every confirmed automatic account to on request and leaves the others alone", async () => {
    const { runPayoutControlMonitor } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily"), acct("acct_weekly", "weekly"), acct("acct_manual", "manual"),
      acct("acct_unlinked", "daily", { metadata: {} }), acct("acct_full", "daily", { type: "standard" })]);
    const r = await runPayoutControlMonitor(w.deps as never, 3, true);
    expect(w.updates).toEqual(["acct_daily", "acct_weekly"]);
    expect(w.notes).toEqual(["acct_daily", "acct_weekly"]);
    expect(r).toMatchObject({ accounts: 5, setToOnRequest: 2, controlled: 3, unsafe: 2, errors: 0 });
  });

  it("waits while a bank payout is already on its way", async () => {
    const { runPayoutControlMonitor } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily")], { acct_daily: [{ id: "po_1", amount: 180, status: "in_transit", created: 1 }] });
    const r = await runPayoutControlMonitor(w.deps as never, 3, true);
    expect(w.updates).toEqual([]);
    expect(r).toMatchObject({ waitingOnBankPayout: 1, setToOnRequest: 0 });
  });

  it("does not wait on a bank payout that has already arrived (found Dec 18 2026 on a real account)", async () => {
    const { runPayoutControlMonitor } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily")], { acct_daily: [{ id: "po_1", amount: 180, status: "paid", created: 1 }] });
    const r = await runPayoutControlMonitor(w.deps as never, 3, true);
    expect(w.updates).toEqual(["acct_daily"]);
    expect(r).toMatchObject({ waitingOnBankPayout: 0, setToOnRequest: 1 });
  });

  it("after a provider notice also waits while a bank payout is on its way", async () => {
    const { observeAndCorrectById } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily")], { acct_daily: [{ id: "po_1", amount: 180, status: "pending", created: 1 }] });
    await observeAndCorrectById(w.deps as never, "acct_daily", "notice", true);
    expect(w.updates).toEqual([]);
  });

  it("puts an account back on request when a provider notice shows it drifted, and does not repeat the change", async () => {
    const { observeAndCorrectById } = await import("./payoutControl.server");
    const w = world([acct("acct_daily", "daily")]);
    await observeAndCorrectById(w.deps as never, "acct_daily", "notice", true);
    await observeAndCorrectById(w.deps as never, "acct_daily", "notice", true);
    expect(w.updates).toEqual(["acct_daily"]);
  });
});
