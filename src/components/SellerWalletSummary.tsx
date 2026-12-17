import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { History, Loader2, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useWithdrawalRequest } from "@/hooks/useWithdrawalRequest";
import { getSellerPayableFn } from "@/lib/payouts.functions";
import { canRequestWithdrawal } from "@/lib/withdrawalPolicy";
import { holdInfo } from "@/lib/payoutHolds";
import { tx, useTxLanguage } from "@/lib/phase2Text";

type Payable = Awaited<ReturnType<typeof getSellerPayableFn>>;
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Seller Hub wallet card. It shows the same server figures as Sales & Wallet and requests a withdrawal through
 * the same step; it holds no balance rules of its own. A figure that could not be loaded shows a dash, never zero.
 */
export function SellerWalletSummary({ onOpenWallet, onOpenHistory }: { onOpenWallet: () => void; onOpenHistory: () => void }) {
  useTxLanguage();
  const { user } = useAuth();
  const getPayable = useServerFn(getSellerPayableFn);
  const [p, setP] = useState<Payable | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try { setP(await getPayable({})); setFailed(false); } catch { setFailed(true); }
  }, [getPayable]);
  useEffect(() => { if (user) void load(); }, [user, load]);
  const withdrawal = useWithdrawalRequest(async (fresh) => { if (fresh) setP(fresh); else await load(); });

  const inFlight = (p?.in_flight_cents ?? 0) > 0;
  const can = !!p && canRequestWithdrawal({ enabled: p.requests_enabled === true, frozen: !!p.frozen, inFlight, availableCents: p.payable_cents });
  const firstHold = p?.holds?.[0];
  const nextRelease = p?.countdowns?.[0];
  const why = !p ? null
    : p.requests_enabled !== true ? tx("Withdrawals are unavailable here. No payout will be requested.")
    : p.frozen ? tx("Account is frozen. Contact support.")
    : inFlight ? tx("A payout is already in progress.")
    : p.payable_cents > 0 ? null
    : firstHold ? tx("{{count}} order on hold: {{reason}}. Open Sales & Wallet for the details.", { count: p.holds.length, reason: tx(holdInfo(firstHold.reason).label) })
    : nextRelease ? tx("Next release: {{time}}.", { time: new Date(nextRelease.release_at).toLocaleString() })
    : p.pending_cents > 0 ? tx("Earnings are pending until the carrier confirms delivery.")
    : tx("No earnings are available to withdraw yet.");
  const figure = (c: number | undefined) => (p && c != null ? usd(c) : "—");

  return (
    <section aria-labelledby="hub-wallet-title" className="pb-panel mb-4 p-3 sm:p-4" data-testid="hub-wallet">
      <h2 id="hub-wallet-title" className="flex items-center gap-2 text-sm font-bold"><Wallet className="h-4 w-4 text-primary" />{tx("Your earnings")}</h2>
      {failed && <p role="alert" className="mt-2 text-xs text-destructive">{tx("Your earnings could not be loaded. Nothing here is zero; please try again.")}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label={tx("Total earnings")} value={figure(p?.total_earnings_cents)} />
        <Figure label={tx("Available to withdraw")} value={figure(p?.payable_cents)} accent />
        <Figure label={tx("Pending")} value={figure(p?.pending_cents)} />
        <Figure label={tx("On hold")} value={figure(p?.on_hold_cents)} />
      </dl>
      {why && <p className="mt-3 text-[11px] text-muted-foreground" data-testid="hub-wallet-why">{why}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => p && withdrawal.request({ requestsEnabled: p.requests_enabled === true, inFlight, frozen: !!p.frozen, payableCents: p.payable_cents, owedCents: p.owed_cents })}
          disabled={!can || withdrawal.submitting}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">
          {withdrawal.submitting && <Loader2 className="h-4 w-4 animate-spin" />}{tx("Request Payout")}
        </button>
        <button type="button" onClick={onOpenHistory} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-muted px-4 py-2 text-sm font-bold">
          <History className="h-4 w-4" />{tx("Payout History")}
        </button>
        <button type="button" onClick={onOpenWallet} className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-primary underline">{tx("Why is money held?")}</button>
      </div>
    </section>
  );
}

function Figure({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase text-muted-foreground">{label}</dt>
      <dd className={`truncate text-base font-bold ${accent ? "text-primary" : ""}`}>{value}</dd>
    </div>
  );
}
