import { sellerConnectReady } from "@/lib/connectStatus";
import { sellerProgressText } from "@/lib/sellerRequirements";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldAlert, ExternalLink, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { useTutorialMode } from "@/lib/tutorialMode";
import {
  startSellerVerification,
  syncConnectAccountStatus,
  getConnectEnvironment,
  getMyConnectStatus,
} from "@/lib/stripe-connect.functions";
import { toast } from "sonner";

/**
 * Blocks seller features (sell, payouts, go live) until Stripe Connect
 * identity verification (KYC) is complete — i.e. the seller's Stripe
 * Connect account has charges_enabled, payouts_enabled, and
 * details_submitted all true.
 *
 * Pairs with SellerAgreementGate (legal acceptance).
 */
/** Pages that can show this step (kept in step with the server's approved return pages). */
const VERIFICATION_RETURN_PAGES = /^\/(?:payouts|sell(?:\/bulk)?|seller(?:\/[^/]+)?|hub|store|listings\/new|vault)$/;
const VERIFICATION_PROBLEMS: Record<"return_page" | "sign_in" | "account_mismatch" | "records" | "stripe_setup" | "stripe_unavailable", string> = {
  return_page: "Verification could not start from this page. Open Sell from the menu and start verification there.",
  sign_in: "Your sign-in has expired or your account is restricted. Sign out, sign in again, then start verification.",
  account_mismatch: "Your existing Stripe seller account could not be matched to this profile, so nothing was changed. Contact PullBid Live support before trying again.",
  records: "We could not reach your seller record just now. Nothing was created twice. Try again in a minute.",
  stripe_setup: "Stripe refused the request to open verification. Nothing is wrong with your details. Please contact PullBid Live support so the payment setup can be checked.",
  stripe_unavailable: "Stripe did not answer just now. Your progress is saved. Try again in a minute to continue where you left off.",
};

export function SellerVerificationGate({ children, setupPage = false, onDismiss }: { children: React.ReactNode; setupPage?: boolean; onDismiss?: () => void }) {
  useTxLanguage();
  const { user, loading } = useAuth();
  const tutorial = useTutorialMode();
  const [checking, setChecking] = useState(true);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resumable, setResumable] = useState(false);
  const startVerification = useServerFn(startSellerVerification);
  const [problem, setProblem] = useState<string | null>(null);
  const [sellingAs, setSellingAs] = useState<"individual" | "business">("individual");
  const [hasAccount, setHasAccount] = useState(false);
  // Where the application stands at Stripe right now, and in which mode (test verification is never real verification).
  const [progress, setProgress] = useState<{ environment?: "test" | "live"; details_submitted?: boolean; charges_enabled?: boolean; payouts_enabled?: boolean; transfers_active?: boolean; outstanding?: string[]; under_review?: boolean; owner_eligibility?: { eligible: boolean; missing: string[] } | null } | null>(null);
  const sync = useServerFn(syncConnectAccountStatus);
  const getEnvironment = useServerFn(getConnectEnvironment);
  const getStatus = useServerFn(getMyConnectStatus);

  useEffect(() => {
    let active = true;
    setChecking(true); setVerified(false); setSubmitted(false); setCheckedFor(null);
    if (tutorial) { setVerified(true); setChecking(false); return; }
    if (loading) return;
    if (!user) { setChecking(false); return; }
    void (async () => {
      if (setupPage) {
        const mode = await getEnvironment().catch(() => null);
        if (!active) return;
        if (mode?.environment === "test") { setVerified(true); setChecking(false); setCheckedFor(user.id); return; }
      }
      let sa: any = await getStatus().catch(() => null);
      if (!active) return;
      const mode = await getEnvironment().catch(() => null);
      if (!active) return;
      // Coming back from Stripe, or holding an account that is not marked ready yet: ask Stripe for the current
      // state now so a seller who finished verification is recognized without pressing anything.
      const returning = typeof window !== "undefined" && /[?&]connect=return/.test(window.location.search);
      if (!sellerConnectReady(sa) && (returning || sa?.stripe_account_id)) {
        const fresh: any = await sync({ data: undefined as any }).catch(() => null);
        if (!active) return;
        if (fresh?.connected) sa = { ...(sa ?? {}), ...fresh };
      }
      setProgress({ ...(sa ?? {}), environment: (sa?.environment ?? mode?.environment) as "test" | "live" | undefined });
      setVerified(sellerConnectReady(sa)); setSubmitted(!!sa?.details_submitted || !!sa?.stripe_account_id);
      setResumable(!!sa?.stripe_account_id && !sa?.details_submitted); setHasAccount(!!sa?.stripe_account_id);
      setCheckedFor(user.id); setChecking(false);
    })();
    return () => { active = false; };
  }, [user?.id, loading, tutorial, setupPage, getEnvironment, getStatus, sync]);

  if (tutorial) return <>{children}</>;
  if (loading || checking || (user && checkedFor !== user.id)) return null;
  if (!user) return <>{children}</>;
  if (verified) return <>{children}</>;

  async function startOnboarding() {
    setBusy(true); setProblem(null);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const here = typeof window !== "undefined" ? window.location.pathname.replace(/\/+$/, "") : "/sell";
      // Stripe may only send the seller back to a page that shows this step; anywhere else returns to Sell.
      const path = VERIFICATION_RETURN_PAGES.test(here) ? here : "/sell";
      const res = await startVerification({
        data: {
          returnUrl: `${origin}${path}?connect=return`,
          refreshUrl: `${origin}${path}?connect=refresh`,
          sellingAs,
        },
      });
      if (res.ok) { window.location.href = res.url; return; }
      setProblem(tx(VERIFICATION_PROBLEMS[res.code]));
      setBusy(false);
    } catch {
      setProblem(tx(typeof navigator !== "undefined" && navigator.onLine === false ? "You are offline. Reconnect to the internet, then start verification again." : VERIFICATION_PROBLEMS.stripe_unavailable));
      setBusy(false);
    }
  }

  async function refreshStatus() {
    setBusy(true);
    try {
      const res: any = await sync({ data: undefined as any });
      if (res?.connected) setProgress(res);
      if (sellerConnectReady(res)) {
        setVerified(true);
        toast.success(tx("Verification confirmed"));
      } else {
        toast.message(tx("Stripe still needs more info to verify you"));
      }
    } catch (e: any) {
      toast.error(memberErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="seller-verification-gate" className="fixed inset-0 z-[280] flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="flex w-full max-w-lg flex-col rounded-2xl bg-card border border-border shadow-2xl max-h-[95dvh]">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div className="grid h-10 w-10 place-content-center rounded-full bg-primary/15 text-primary">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold">{tx("Identity verification required")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {tx("Verify your identity with Stripe to start selling, going live, and receiving payouts.")}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm space-y-3">
          <p className="text-muted-foreground">
            {tx("All sellers must complete Stripe identity verification (KYC) before:")}
          </p>
          <ul className="space-y-1.5 text-xs">
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> {tx("Listing items for sale")}</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> {tx("Starting a live stream or hosting auctions")}</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> {tx("Receiving payouts")}</li>
          </ul>
          <p className="text-xs text-muted-foreground">
            {tx("This protects buyers, sellers, and the platform from fraud, chargebacks, and payout abuse. Takes ~2 minutes.")}
          </p>
          <div data-testid="seller-verification-mode" className={`rounded-xl border p-3 text-xs ${progress?.environment === "test" ? "border-sky-500/40 bg-sky-500/10" : "border-border bg-muted/40"}`}>
            {progress?.environment === "test"
              ? <><strong className="block text-sm">{tx("Test mode (sandbox)")}</strong>{tx("This address uses Stripe test mode. Verification here uses Stripe's test details, is not real identity verification, and never allows real sales or payouts. Real verification happens on the published site.")}</>
              : <><strong className="block text-sm">{tx("Real Stripe verification")}</strong>{tx("Stripe checks your real identity, business and bank details. PullBid Live never sees your ID document or full bank number, and nobody at PullBid Live can mark this step as passed.")}</>}
          </div>
          {!hasAccount && (
            <fieldset data-testid="seller-selling-as" className="rounded-xl border border-border p-3 text-xs">
              <legend className="px-1 text-sm font-semibold text-foreground">{tx("How do you sell?")}</legend>
              {([["individual", "As myself (most sellers)", "No company or website needed. We fill in your name, email, address and your PullBid Live store page for you."], ["business", "As a registered business", "Choose this only if you have a registered company. Stripe will ask for its details."]] as const).map(([value, label, note]) => (
                <label key={value} className="mt-2 grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-2">
                  <input type="radio" name="selling-as" className="mt-0.5" checked={sellingAs === value} onChange={() => setSellingAs(value)} />
                  <span><span className="block font-semibold text-foreground">{tx(label)}</span><span className="text-muted-foreground">{tx(note)}</span></span>
                </label>
              ))}
              <p className="mt-2 text-muted-foreground">{tx("Stripe still asks for what only it may check: your date of birth, tax number, ID if needed and bank account.")}</p>
            </fieldset>
          )}
          {progress && (submitted || resumable) && (
            <div data-testid="seller-verification-progress" className="rounded-xl border border-border p-3 text-xs">
              <p className="font-semibold text-foreground">{tx(sellerProgressText(progress))}</p>
              <ul className="mt-2 space-y-1">
                {([["Form submitted to Stripe", progress.details_submitted], ["Payments enabled by Stripe", progress.charges_enabled], ["Payouts enabled by Stripe", progress.payouts_enabled]] as const).map(([label, done]) => (
                  <li key={label} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2"><span aria-hidden className={done ? "text-emerald-500" : "text-muted-foreground"}>{done ? "✓" : "○"}</span><span>{tx(label)}<span className="sr-only">: {done ? tx("done") : tx("not yet")}</span></span></li>
                ))}
              </ul>
              {!!progress.outstanding?.length && <><p className="mt-2 font-semibold text-foreground">{tx("Stripe still needs:")}</p><ul className="mt-1 list-disc space-y-0.5 pl-5">{progress.outstanding.map((o) => <li key={o}>{tx(o)}</li>)}</ul></>}
              {progress.owner_eligibility && !progress.owner_eligibility.eligible && !!progress.owner_eligibility.missing.length && (
                <><p className="mt-2 font-semibold text-foreground">{tx("Owner seller account: checked automatically, still missing:")}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{progress.owner_eligibility.missing.map((m) => <li key={m}>{tx(({ stripe_verification: "Completed Stripe verification", seller_agreement: "The accepted Seller Agreement", mailing_address: "A mailing address on your account", account_standing: "An account in good standing" } as Record<string, string>)[m] ?? "Another recorded requirement")}</li>)}</ul></>
              )}
              {progress.under_review && !progress.outstanding?.length && <p className="mt-2">{tx("Stripe is checking what you sent. This usually takes minutes, sometimes a day or two.")}</p>}
            </div>
          )}
          {resumable ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              {tx("You started verification but did not finish. Continue where you left off; what you already entered is saved with Stripe.")}
            </div>
          ) : submitted && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              {tx("Stripe is reviewing your information. Refresh status after a minute.")}
            </div>
          )}
          {problem && <div role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs font-semibold text-foreground">{problem}</div>}
        </div>

        <div className="space-y-2 border-t border-border px-5 py-4">
          <button
            disabled={busy}
            onClick={startOnboarding}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            <ExternalLink className="h-4 w-4" />
            {busy ? tx("Opening Stripe…") : submitted ? tx("Continue verification") : tx("Verify with Stripe")}
          </button>
          {submitted && (
            <button
              disabled={busy}
              onClick={refreshStatus}
              className="w-full rounded-xl border border-border py-2 text-xs font-semibold text-foreground disabled:opacity-50"
            >
              {tx("Refresh status")}
            </button>
          )}
          {onDismiss ? (
            <button onClick={onDismiss} data-testid="seller-verification-not-now" className="block min-h-11 w-full rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted">{tx("Not now")}</button>
          ) : (
            <Link
              to="/"
              className="block w-full rounded-xl border border-border py-2 text-center text-xs text-muted-foreground hover:bg-muted"
            >
              {tx("Not now — back to home")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
