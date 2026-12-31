import { SellerCostNote } from "@/components/seller/ProceedsEstimate";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldCheck, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SELLER_AGREEMENT_VERSION } from "@/lib/legal";
import { DELIVERY_RELEASE_HOURS } from "@/lib/payoutTiers";
import { APPROVED_FEE_SCHEDULE as S, promoVars } from "@/lib/approvedFeeSchedule";
import { PROMO_SUMMARY } from "@/lib/introPromotion";
import { LOWEST_TIER, PROTECTION_DAYS, STANDARD_RATE_BPS, TIER_WINDOW_DAYS, ratePct } from "@/lib/sellerTiers";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useSellerAgreementStatus } from "@/hooks/useSellerAgreementStatus";
import { useTutorialMode } from "@/lib/tutorialMode";

/**
 * Sellers accept each version of the Seller Agreement and the Seller & Host Agreement once.
 * "block" (default) covers selling pages (sell, list, go live) until accepted.
 * "notice" never covers the page: orders, withdrawals and support stay usable while acceptance is pending.
 * Renders nothing extra for buyers.
 * `force` asks a member who is not a seller yet (starting to sell, take offers or trade from My Vault) and
 * `onDismiss` turns the way out into a plain "Not now" that stays on the page.
 */
export function SellerAgreementGate({ children, mode = "block", force = false, onDismiss }: { children: React.ReactNode; mode?: "block" | "notice"; force?: boolean; onDismiss?: () => void }) {
  useTxLanguage();
  const { loading, needsAcceptance, isSellerOrHost, state, acceptedCurrent, refresh } = useSellerAgreementStatus();
  const tutorial = useTutorialMode();
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  if (tutorial) return <>{children}</>;
  if (loading) return mode === "notice" ? <>{children}</> : null;
  if (force ? acceptedCurrent : !isSellerOrHost || !needsAcceptance) return <>{children}</>;
  const update = state === "update";

  async function accept() {
    setSaving(true);
    const ua = typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 200) : null;
    // The host agreement record first: the seller is cleared only once both are on record. Both are safe to repeat.
    const host = await (supabase.rpc as any)("accept_legal_document", { _document_type: "seller_host_agreement", _version: SELLER_AGREEMENT_VERSION, _user_agent: ua });
    const seller = host.error ? host : await (supabase.rpc as any)("accept_seller_agreement", { _version: SELLER_AGREEMENT_VERSION, _user_agent: ua });
    if (seller.error) {
      toast.error(tx("Couldn't save your acceptance. Please try again."));
      setSaving(false);
      return;
    }
    await refresh();
    toast.success(tx("Agreement accepted. You're cleared to sell."));
    setSaving(false);
    setOpen(false);
  }

  const dialog = (
    <div className="fixed inset-0 z-[290] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="seller-agreement-title" data-testid="seller-agreement-gate">
      <div className="flex max-h-[95dvh] w-full max-w-lg flex-col rounded-2xl border border-border bg-card shadow-2xl">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-border px-5 py-4">
          <div className="grid h-10 w-10 place-content-center rounded-full bg-primary/15 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="seller-agreement-title" className="text-base font-bold">{tx(update ? "Updated Seller Agreement" : "Seller & Live Host Agreement")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {tx(update ? "Please accept the updated agreements before your next sale. You only need to do this once for this version." : force ? "Required once before you sell, take offers or trade. Keeping items in your Vault never needs it." : "Required before selling, going live or hosting auctions.")}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">
          <h3 className="text-sm font-bold">{tx("What changed in selling fees")}</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-muted-foreground" data-testid="selling-fee-summary">
            <li>{tx("Your selling fee is now set by seven seller tiers: {{start}} to begin with, down to {{low}}, by your eligible delivered sales of the last {{window}} days. This replaces the weekly commission.", { start: ratePct(STANDARD_RATE_BPS), low: ratePct(LOWEST_TIER.rateBps), window: TIER_WINDOW_DAYS })}</li>
            <li>{tx("A tier you reach keeps its rate for {{days}} days.", { days: PROTECTION_DAYS })}</li>
            <li>{tx("Fees on sales you already made do not change. A new rate applies only to later sales.")}</li>
            <li>{tx("First-time seller offer:")} {tx(PROMO_SUMMARY, promoVars(S.firstTimeSeller))} {tx("If this offer changes, a seller who is already enrolled keeps the rate they were given.")}</li>
          </ul>
          <h3 className="mt-4 text-sm font-bold">{tx("What changed in payouts")}</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-muted-foreground" data-testid="payout-policy-summary">
            <li>{tx("You can withdraw 100% of your eligible earnings from an order {{hours}} hours after the carrier confirms delivery, whatever your experience or sales volume.", { hours: DELIVERY_RELEASE_HOURS })}</li>
            <li>{tx("The 10%, 30%, 70% and 95% payout levels and the reserved 5% no longer apply.")}</li>
            <li>{tx("Your share can be reduced to 30% or 10% only for a time, for documented excessive refunds, disputes, late shipments or fraud indicators. Orders outside your control are not counted.")}</li>
            <li>{tx("You are told the reason, you can appeal, and 100% returns automatically.")}</li>
            <li>{tx("Holds on individual orders for disputes or reviews, and payment provider restrictions, still apply.")}</li>
          </ul>
          {update && <p className="mt-3 rounded-lg bg-muted/40 p-2 text-xs">{tx("You don't need to reapply or verify your identity again. Your orders, withdrawals and support stay available while you decide.")}</p>}

          {!update && <div className="mt-3"><SellerCostNote /></div>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/legal/seller-agreement" target="_blank" className="rounded-full border border-border px-3 py-1.5 text-xs text-primary underline">{tx("Read the full Seller Agreement")}</Link>
            <Link to="/legal/seller-host-agreement" target="_blank" className="rounded-full border border-border px-3 py-1.5 text-xs text-primary underline">{tx("Read the full Seller & Host Agreement")}</Link>
          </div>

          <label className="mt-4 flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span className="text-sm">{tx("I have read and agree to the Seller Agreement and the Seller & Host Agreement (version {{version}}).", { version: SELLER_AGREEMENT_VERSION })}</span>
          </label>
        </div>

        <div className="space-y-2 border-t border-border px-5 py-4">
          <button disabled={!agree || saving} onClick={accept} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-50">
            <CheckCircle2 className="h-4 w-4" />
            {saving ? "…" : tx("Accept & Continue")}
          </button>
          {mode === "notice" ? (
            <button onClick={() => setOpen(false)} className="block w-full rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Close")}</button>
          ) : onDismiss ? (
            <button onClick={onDismiss} data-testid="seller-agreement-not-now" className="block min-h-11 w-full rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Not now")}</button>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Link to="/orders" className="rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("My orders")}</Link>
              <Link to="/payouts" className="rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Sales & Wallet")}</Link>
              <Link to="/support" className="rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Support")}</Link>
              <Link to="/" className="rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Not now")}</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === "block") return dialog;
  return (
    <>
      <div className="mx-auto mt-4 w-full max-w-5xl px-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-primary/10 p-3 ring-1 ring-primary/30" data-testid="seller-agreement-notice">
          <p className="min-w-0 text-xs">{tx("The Seller Agreement was updated. Accept it before your next sale. Your orders and withdrawals are not affected.")}</p>
          <button onClick={() => setOpen(true)} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">{tx("Review and accept")}</button>
        </div>
      </div>
      {children}
      {open && dialog}
    </>
  );
}
