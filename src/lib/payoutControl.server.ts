/**
 * Payout control (server only): observes seller payment accounts at the provider, records drift and bank payouts
 * PullBid Live did not request, and answers the gate before a new sale. The database decides the status.
 */
import { assessPayoutControl, MANUAL_SCHEDULE, PAYOUT_CONTROL_REFUSAL, PAYOUT_CONTROL_SETTING, payoutControlEnforced, payoutDestinationRef, type ControlAccount } from "./payoutControl";

type Money = Array<{ amount: number; currency: string }> | null | undefined;
const usd = (m: Money) => (m ?? []).filter((x) => x.currency === "usd").reduce((s, x) => s + x.amount, 0);
export type SeenPayout = { id: string; amount: number; automatic?: boolean | null; method?: string | null; status: string; created: number };
export interface ControlProvider {
  accounts: {
    list(params: { limit: number; starting_after?: string }): Promise<{ data: ControlAccount[]; has_more: boolean }>;
    retrieve(id: string): Promise<ControlAccount>;
    update(id: string, params: typeof MANUAL_SCHEDULE): Promise<ControlAccount>;
  };
  balance: { retrieve(params: Record<string, never>, opts: { stripeAccount: string }): Promise<{ available?: Money; pending?: Money }> };
  payouts: { list(params: { limit: number; created?: { gte: number } }, opts: { stripeAccount: string }): Promise<{ data: SeenPayout[] }> };
}
type Rpc = { data: unknown; error: { message: string } | null };
export interface ControlDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Rpc>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
}
export type ControlDeps = { db: ControlDb; provider: ControlProvider; mode: "test" | "live" };

async function call<T>(db: ControlDb, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const linkTable = (mode: "test" | "live") => (mode === "live" ? "stripe_accounts" : "stripe_test_accounts");

/** Records one account as the provider reports it now. `withBalance` also reads its provider balance. */
export async function observeAccount(deps: ControlDeps, account: ControlAccount, linkedSellerId: string | null, source: string, withBalance = false): Promise<{ status: string; reasons: string[]; event: string | null }> {
  const a = assessPayoutControl(account, linkedSellerId);
  let available: number | null = null, pending: number | null = null;
  if (withBalance) {
    try { const b = await deps.provider.balance.retrieve({}, { stripeAccount: account.id }); available = usd(b.available); pending = usd(b.pending); } catch { /* balance stays unknown */ }
  }
  const result = await call<{ status: string; reasons: string[]; event: string | null }>(deps.db, "payout_control_observe", {
    _environment: deps.mode, _account: account.id, _seller: linkedSellerId, _type: account.type ?? null, _dashboard: a.dashboard, _country: account.country ?? null,
    _interval: a.interval, _delay: account.settings?.payouts?.schedule?.delay_days ?? null, _payouts_enabled: account.payouts_enabled === true,
    _owner_matches: a.ownerMatches, _available: available, _pending: pending, _source: source,
  });
  await watchDestination(deps, account, linkedSellerId, source);
  return result;
}
/**
 * Tells the seller, in the app and by email, when the bank or card that receives their withdrawals is not the one last
 * seen. The first sighting is only remembered. Never blocks or changes anything, and never reads bank numbers.
 */
async function watchDestination(deps: ControlDeps, account: ControlAccount, sellerId: string | null, source: string): Promise<void> {
  try {
    const ref = payoutDestinationRef(account);
    if (ref === undefined) return; // the provider did not say: unknown is not "removed"
    const seen = await call<{ changed?: boolean; event_id?: number; removed?: boolean; seller_id?: string | null }>(deps.db, "payout_destination_observe", { _environment: deps.mode, _account: account.id, _seller: sellerId, _ref: ref, _source: source });
    const seller = sellerId ?? seen?.seller_id ?? null;
    if (!seen?.changed || deps.mode !== "live" || !seller) return;
    const body = seen.removed ? "The bank or card that receives your withdrawals was removed. If this was not you, change your password now and contact support." : "The bank or card that receives your withdrawals was changed. If this was not you, change your password now and contact support.";
    await deps.db.rpc("notify_user", { _user_id: seller, _type: "security", _category: "account", _body: body, _link: "/payouts" });
    await deps.db.from("account_audit_log").insert({ subject_user_id: seller, actor_user_id: null, event_type: "admin_note", severity: "medium", summary: "Payout destination changed at the payment provider", details: { removed: seen.removed === true, source, environment: deps.mode } });
    await (await import("./eventEmails.server")).sendEventEmail(deps.db, seller, "security_alert", { eventId: `payout-destination-${seen.event_id ?? "x"}`, headline: seen.removed ? "Your payout bank or card was removed" : "Your payout bank or card was changed", detail: `${body} Open Sales & Wallet to see where withdrawals are paid now.`, path: "/payouts" });
  } catch (e) { console.error("payout destination watch failed", (e as Error)?.message); }
}

/** After a provider notice about one account: read it back and record it. */
export async function observeAccountById(deps: ControlDeps, accountId: string, source: string): Promise<void> {
  const { data } = await deps.db.from(linkTable(deps.mode)).select("seller_id").eq("stripe_account_id", accountId).maybeSingle();
  await observeAccount(deps, await deps.provider.accounts.retrieve(accountId), (data as { seller_id?: string } | null)?.seller_id ?? null, source);
}

export type MonitorResult = { accounts: number; controlled: number; unsafe: number; drift: number; unexpectedPayouts: number; linkedButMissing: number; errors: number; setToOnRequest: number; waitingOnBankPayout: number; readinessUpdated: number };
/**
 * One pass over every seller account at the provider. With `enforce` false (always, until payout control is released
 * here) it only reads. With `enforce` true it also sets each confirmed seller account that the provider still pays
 * automatically to pay out on request, the one change the app may send, and waits when a bank payout is on its way.
 */
export async function runPayoutControlMonitor(deps: ControlDeps, lookbackDays = 3, enforce = false): Promise<MonitorResult> {
  type Link = { seller_id: string; stripe_account_id: string; charges_enabled?: boolean | null; payouts_enabled?: boolean | null; details_submitted?: boolean | null };
  const { data: links } = await deps.db.from(linkTable(deps.mode)).select("seller_id,stripe_account_id,charges_enabled,payouts_enabled,details_submitted").limit(5000);
  const linkRows = (links ?? []) as Link[];
  const linked = new Map<string, string>(linkRows.map((l) => [l.stripe_account_id, l.seller_id]));
  const stored = new Map<string, Link>(linkRows.map((l) => [l.stripe_account_id, l]));
  const seen = new Set<string>();
  const out: MonitorResult = { accounts: 0, controlled: 0, unsafe: 0, drift: 0, unexpectedPayouts: 0, linkedButMissing: 0, errors: 0, setToOnRequest: 0, waitingOnBankPayout: 0, readinessUpdated: 0 };
  const gte = Math.floor(Date.now() / 1000) - lookbackDays * 86400;
  let after: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = await deps.provider.accounts.list({ limit: 100, ...(after ? { starting_after: after } : {}) });
    for (const account of res.data) {
      seen.add(account.id); out.accounts++;
      try {
        let r = await observeAccount(deps, account, linked.get(account.id) ?? null, "monitor", true);
        if (r.event === "drift") out.drift++;
        // A seller whose readiness changed at the provider without a notice reaching PullBid Live is brought up to date here,
        // so nobody stays "not ready" in Seller Hub until they happen to open the page. Records only; nothing is sent to the provider.
        const was = stored.get(account.id);
        const now = account as ControlAccount & { charges_enabled?: boolean | null; details_submitted?: boolean | null };
        if (was && (was.charges_enabled === true) !== (now.charges_enabled === true) || was && (was.payouts_enabled === true) !== (now.payouts_enabled === true) || was && (was.details_submitted === true) !== (now.details_submitted === true)) {
          try { const { saveConnectSnapshot } = await import("./connectStatus"); if (await saveConnectSnapshot(deps.db, deps.mode, now as never)) out.readinessUpdated++; }
          catch (e) { console.error("[payout-control] readiness update failed", (e as Error).message.slice(0, 160)); }
        }
        let onItsWay = false;
        if (account.payouts_enabled) {
          const payouts = await deps.provider.payouts.list({ limit: 100, created: { gte } }, { stripeAccount: account.id });
          for (const p of payouts.data) {
            const verdict = await call<string>(deps.db, "payout_control_seen_payout", {
              _environment: deps.mode, _account: account.id, _payout_id: p.id, _amount_cents: p.amount, _automatic: p.automatic === true, _method: p.method ?? null,
              _status: p.status, _created: new Date(p.created * 1000).toISOString(),
            });
            if (verdict === "unexpected") out.unexpectedPayouts++;
          }
        }
        if (enforce && needsOnRequest(account, linked.get(account.id) ?? null)) {
          onItsWay = await bankPayoutOnItsWay(deps, account.id);
          if (onItsWay) out.waitingOnBankPayout++;
          else { r = await applyManualSchedule(deps, account.id, true).then((x) => ({ ...x, event: null })); out.setToOnRequest++; }
        }
        if (r.status === "controlled") out.controlled++; else out.unsafe++;
      } catch (e) { out.errors++; console.error("[payout-control] account check failed", (e as Error).message.slice(0, 160)); }
    }
    const last = res.data[res.data.length - 1];
    if (!res.has_more || !last) break;
    after = last.id;
  }
  for (const id of linked.keys()) if (!seen.has(id)) out.linkedButMissing++;
  return out;
}

/** True for a confirmed seller account PullBid Live may control that the provider still pays automatically. */
export function needsOnRequest(account: ControlAccount, linkedSellerId: string | null): boolean {
  const a = assessPayoutControl(account, linkedSellerId);
  return a.platformCanSetSchedule && a.ownerMatches && a.interval !== "manual";
}

/**
 * True while the provider has a bank payout for this account that has not arrived yet. Decided from each payout's own
 * status, never from a status filter: the provider ignores a filter value it does not know ("in_transit") and answers
 * with every payout, which made an old paid payout look like one still on its way.
 */
export async function bankPayoutOnItsWay(deps: ControlDeps, accountId: string): Promise<boolean> {
  const recent = await deps.provider.payouts.list({ limit: 100 }, { stripeAccount: accountId });
  return recent.data.some((p) => p.status === "pending" || p.status === "in_transit");
}

/** After a provider notice: record the account, and once payout control is released put it back on request if it drifted. */
export async function observeAndCorrectById(deps: ControlDeps, accountId: string, source: string, enforce: boolean): Promise<void> {
  const { data } = await deps.db.from(linkTable(deps.mode)).select("seller_id").eq("stripe_account_id", accountId).maybeSingle();
  const seller = (data as { seller_id?: string } | null)?.seller_id ?? null;
  const account = await deps.provider.accounts.retrieve(accountId);
  await observeAccount(deps, account, seller, source);
  if (enforce && needsOnRequest(account, seller) && !(await bankPayoutOnItsWay(deps, accountId))) await applyManualSchedule(deps, accountId, true);
}

/** Sets one account to pay out on request. Refused unless payout control is released here; never used on a seller with a full provider dashboard. */
export async function applyManualSchedule(deps: ControlDeps, accountId: string, enforced: boolean): Promise<{ status: string; reasons: string[] }> {
  if (!enforced) throw new Error("Payout control is not released here. Nothing was changed.");
  const { data } = await deps.db.from(linkTable(deps.mode)).select("seller_id").eq("stripe_account_id", accountId).maybeSingle();
  const seller = (data as { seller_id?: string } | null)?.seller_id ?? null;
  const before = assessPayoutControl(await deps.provider.accounts.retrieve(accountId), seller);
  if (!before.platformCanSetSchedule) throw new Error("PullBid Live cannot control payouts on this kind of account. Nothing was changed.");
  if (!before.ownerMatches) throw new Error("The account is not confirmed as this seller's. Nothing was changed.");
  const updated = before.interval === "manual" ? await deps.provider.accounts.retrieve(accountId) : await deps.provider.accounts.update(accountId, MANUAL_SCHEDULE);
  if (before.interval !== "manual") await call(deps.db, "payout_control_note", { _environment: deps.mode, _account: accountId, _seller: seller, _event: "schedule_set", _details: { from: before.interval, to: "manual" } });
  const r = await observeAccount(deps, updated, seller, "schedule_set");
  return { status: r.status, reasons: r.reasons };
}

function modeOrNull(): Promise<"test" | "live" | null> {
  return import("./paymentClients.server").then((m) => { try { return m.currentPaymentMode(); } catch { return null; } });
}
export async function payoutControlEnforcedHere(): Promise<boolean> {
  return payoutControlEnforced({ mode: await modeOrNull(), backendUrl: process.env["SUPABASE_URL"], released: process.env[PAYOUT_CONTROL_SETTING] });
}

/** The provider and records for this environment, or null when the payment client refuses here. */
export async function controlHere(): Promise<ControlDeps | null> {
  const mode = await modeOrNull();
  if (!mode) return null;
  try {
    const { getStripe } = await import("./paymentClients.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return { db: supabaseAdmin as unknown as ControlDb, provider: getStripe() as unknown as ControlProvider, mode };
  } catch { return null; }
}

/**
 * The gate before a new sale that would put money in a seller's provider balance. While payout control is not
 * released it does nothing (today's behaviour). Once released, a seller whose account is not confirmed as paying out
 * only on request, or was not checked recently, cannot take the sale.
 */
export async function assertSellerPayoutControlled(sellerId: string): Promise<void> {
  if (!(await payoutControlEnforcedHere())) return;
  const mode = await modeOrNull();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabaseAdmin as any).rpc("seller_payout_controlled", { _seller: sellerId, _environment: mode });
  if (error || data !== true) throw new Error(PAYOUT_CONTROL_REFUSAL);
}
