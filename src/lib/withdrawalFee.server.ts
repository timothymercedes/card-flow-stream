// Server-only reads for the withdrawal fee policy and the Seller Payout & Connect Fee Reserve. Reads only: nothing here
// charges a fee, moves money, changes a switch or writes a line. Only the Owner gets the reserve.
import { withdrawalFeeState, proposedSamples, WITHDRAWAL_FEE_POLICIES, LIST_PRICE_UNVERIFIED, type FeeState } from "./withdrawalFee";
import { proposalImpact, proposedHistoricalEntries, reservePosition, RESERVE_KINDS, type ProviderFeeRecord, type ReserveKind, type ReserveLine } from "./payoutFeeReserve";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const MISSING = new Set(["PGRST205", "42P01"]);
const PAGE = 1000, MAX_PAGES = 20;

export function feeStateHere(now = Date.now()): FeeState { return withdrawalFeeState(process.env, now); }

export type PayoutFeeReserveData = Awaited<ReturnType<typeof readPayoutFeeReserve>>;

/** `userDb` is the caller's own client (the role check); `admin` reads the ledger no browser can read. Null unless the Owner asks. */
export async function readPayoutFeeReserve(userDb: Db, admin: Db, userId: string, input: { environment: "live" | "sandbox"; since: string | null; until: string | null }, readProviderFees: () => Promise<ProviderFeeRecord[] | null>) {
  const roles = await userDb.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (roles.error || !(roles.data ?? []).length) return null;
  const state = feeStateHere();
  const policy = {
    switches: { standardFeeOn: state.standardFeeOn, instantAvailable: state.instantAvailable, instantFeeOn: state.instantFeeOn, surplusTransferOn: false as const },
    offBecause: state.offBecause,
    versions: WITHDRAWAL_FEE_POLICIES.map((p) => ({ ...p })),
    samples: proposedSamples([374, 1000, 10000, 100000]),
    listPrices: LIST_PRICE_UNVERIFIED,
  };

  const lines: ReserveLine[] = []; let installed = true, complete = true, target: number | null = null;
  for (let page = 0, after = 0; ; page++) {
    const r = await admin.from("payout_fee_reserve_ledger").select("id,environment,kind,amount_cents,period,seller_id,payout_request_id,provider_ref,note,created_at").eq("environment", input.environment).gt("id", after).order("id", { ascending: true }).limit(PAGE);
    if (r.error) { if (MISSING.has(r.error.code ?? "")) { installed = false; break; } throw new Error("The Seller Payout & Connect Fee Reserve could not be read."); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = ((r.data ?? []) as any[]).filter((l) => (RESERVE_KINDS as readonly string[]).includes(l.kind)).map((l): ReserveLine => ({ id: Number(l.id), environment: l.environment, kind: l.kind as ReserveKind, amountCents: Number(l.amount_cents), period: l.period ?? null, sellerId: l.seller_id ?? null, payoutRequestId: l.payout_request_id ?? null, providerRef: l.provider_ref ?? null, note: l.note ?? null, createdAt: String(l.created_at) }));
    lines.push(...rows);
    if ((r.data ?? []).length < PAGE) break;
    if (page + 1 >= MAX_PAGES) { complete = false; break; }
    after = Number((r.data as { id: number }[])[r.data.length - 1]!.id);
  }
  if (installed) {
    const s = await admin.from("withdrawal_fee_settings").select("reserve_target_cents").eq("environment", input.environment).maybeSingle();
    if (s.error) throw new Error("The reserve settings could not be read.");
    target = s.data?.reserve_target_cents ?? null;
  }
  const inRange = (at: string) => (!input.since || at >= input.since) && (!input.until || at < input.until);
  const shown = lines.filter((l) => inRange(l.createdAt));
  // The position is always the whole ledger (a balance is not a date range); the period figures use the same lines, filtered.
  const position = reservePosition(lines, target), period = reservePosition(shown, target);

  // Stripe's own charges, read-only, for the proposal. Unavailable outside the published site and for the sandbox view.
  let provider: ProviderFeeRecord[] | null = null;
  if (input.environment === "live") { try { provider = await readProviderFees(); } catch { provider = null; } }
  const recorded = new Set(lines.map((l) => l.providerRef).filter((v): v is string => !!v));
  const proposal = provider ? proposedHistoricalEntries(provider, recorded) : null;
  return {
    installed, complete, environment: input.environment, policy, position, period, lines: shown,
    proposal: proposal ? { ...proposal, impact: proposalImpact(position, proposal.proposed) } : null,
  };
}

/** Stripe's fee lines on the platform's own balance (live). Read-only; throws anywhere but the published site. */
export async function liveProviderFees(): Promise<ProviderFeeRecord[]> {
  const { createStripeClient } = await import("./paymentClients.server");
  const stripe = createStripeClient("live");
  const out: ProviderFeeRecord[] = []; let after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const r = await stripe.balanceTransactions.list({ type: "stripe_fee", limit: 100, ...(after ? { starting_after: after } : {}) });
    for (const t of r.data) out.push({ id: t.id, createdAt: new Date(t.created * 1000).toISOString(), amountCents: t.amount, currency: t.currency, description: t.description ?? null });
    if (!r.has_more || !r.data.length) break;
    after = r.data[r.data.length - 1]!.id;
  }
  return out;
}
