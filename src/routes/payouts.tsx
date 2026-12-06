import { PageTitle } from "@/components/PageKit";
import { Wallet as HeroIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  createConnectOnboardingLink,
  syncConnectAccountStatus,
  getMyConnectStatus,
  createConnectLoginLink,
  createConnectUpdateLink,
  getConnectEnvironment,
} from "@/lib/stripe-connect.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { SellerAgreementGate } from "@/components/SellerAgreementGate";
import { SellerVerificationGate } from "@/components/SellerVerificationGate";
import { HeaderSearch } from "@/components/HeaderSearch";
import { BackButton } from "@/components/BackButton";
import { PayoutBreakdown } from "@/components/PayoutBreakdown";
import { TwoStepVerify } from "@/components/security/TwoStepVerify";

export const Route = createFileRoute("/payouts")({
  head: () => ({ meta: [
    { title: "Seller payouts — PullBid Live" },
    { name: "description", content: "Review seller payment readiness and manage your PullBid Live payout account." },
    { property: "og:title", content: "Seller payouts — PullBid Live" },
    { property: "og:description", content: "Your seller payment account and payout history on PullBid Live." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: PayoutsPage,
  errorComponent: ({ error, reset }) => {
    console.error("payouts route error", error);
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-xl font-bold">Couldn't load payouts</h1>
          <p className="mt-2 text-sm text-muted-foreground">Please try again.</p>
          <button onClick={reset} className="mt-4 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Retry</button>
        </div>
      </div>
    );
  },
});

function PayoutsPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const getStatus = useServerFn(getMyConnectStatus);
  const sync = useServerFn(syncConnectAccountStatus);
  const createLink = useServerFn(createConnectOnboardingLink);
  const loginLink = useServerFn(createConnectLoginLink);
  const updateLink = useServerFn(createConnectUpdateLink);
  const getEnvironment = useServerFn(getConnectEnvironment);

  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needMfa, setNeedMfa] = useState(false);
  const [mode, setMode] = useState<{ environment: "test" | "live"; ready: boolean } | null>(null);

  useEffect(() => { getEnvironment().then(setMode).catch(() => setMode(null)); }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { returnTo: "/payouts" } as any, replace: true });
      return;
    }
    refresh();
  }, [user, authLoading]);

  // Auto-sync if returning from Stripe onboarding
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("from") === "stripe") {
      handleSync();
    }
  }, []);

  async function refresh() {
    setLoading(true);
    try {
      const s = await getStatus();
      setStatus(s);
    } catch (e: any) {
      console.error("getMyConnectStatus failed", e);
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }

  // Open a Stripe URL in a NEW TAB. Never assigns to window.top.location.href
  // — that throws inside the Lovable preview iframe ("does not have permission
  // to navigate the target frame"). If popups are blocked, fall back to a
  // toast with a clickable link the user can tap (user-initiated anchor
  // clicks are NOT blocked).
  function openStripeUrl(url: string, label = "Open Stripe") {
    try {
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (opened) return;
    } catch {
      // ignore — fall through to toast
    }
    toast(`${label} — click below to continue in a new tab`, {
      duration: 60000,
      action: {
        label: "Open Stripe",
        onClick: () => {
          const a = document.createElement("a");
          a.href = url;
          a.target = "_blank";
          a.rel = "noopener,noreferrer";
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
      },
    });
  }

  async function handleConnect() {
    setBusy(true);
    try {
      const origin = window.location.origin;
      const { url } = await createLink({
        data: {
          returnUrl: `${origin}/payouts?from=stripe`,
          refreshUrl: `${origin}/payouts`,
        },
      });
      openStripeUrl(url, "Stripe onboarding ready");
    } catch (e: any) {
      toast.error(e.message ?? "Could not start onboarding");
    } finally {
      setBusy(false);
    }
  }


  async function handleSync() {
    setBusy(true);
    try {
      const result = await sync();
      if ("error" in result) throw new Error(result.error);
      await refresh();
      toast.success("Account status updated");
    } catch (e: any) {
      toast.error(e.message ?? "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const ready = status?.charges_enabled && status?.payouts_enabled && status?.details_submitted && status?.transfers_active !== false;
  const statusLabel = ({ incomplete: "Setup not finished", pending: "Stripe is reviewing your details", restricted: "Stripe needs more information", complete: "Ready to receive payouts" } as Record<string, string>)[String(status?.onboarding_status ?? "")];

  return (
    <AppShell>
    <SellerAgreementGate>
    <SellerVerificationGate setupPage>
    <div className="mx-auto w-full max-w-2xl px-4 py-8 space-y-6">
      <div>
        <PageTitle icon={HeroIcon} tone="primary" title={<>Payouts</>} />
        {mode?.environment === "test" && (
          <p role="status" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            <strong>Stripe test mode.</strong>{" "}
            {mode.ready
              ? "Payout setup here creates a test account only. No real bank details are needed and no real funds will move."
              : "Test payout setup is not switched on yet, so accounts cannot be connected from this preview."}
          </p>
        )}
        <p className="text-muted-foreground">Connect your Stripe account to receive payments from buyers.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            Stripe Connect
            {ready ? (
              <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">
                <CheckCircle2 className="h-3 w-3 mr-1" /> Active
              </Badge>
            ) : status ? (
              <Badge variant="secondary">
                <AlertCircle className="h-3 w-3 mr-1" /> Incomplete
              </Badge>
            ) : (
              <Badge variant="outline">Not connected</Badge>
            )}
          </CardTitle>
          <CardDescription>
            We use Stripe to securely process payments and send funds to your bank. The platform
            takes a 5% fee per sale.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <StatusRow label="Charges enabled" ok={!!status.charges_enabled} />
              <StatusRow label="Payouts enabled" ok={!!status.payouts_enabled} />
              <StatusRow label="Details submitted" ok={!!status.details_submitted} />
              {typeof status.transfers_active === "boolean" && <StatusRow label="Can receive transfers" ok={status.transfers_active} />}
              {statusLabel && <div className="col-span-2 text-muted-foreground">Status: <span className="font-medium text-foreground">{statusLabel}</span></div>}
              <div className="text-muted-foreground">
                Deliveries: <span className="text-foreground font-medium">{status.deliveries_count ?? 0}</span>
              </div>
            </div>
          )}

          <div className="flex gap-2 flex-wrap">
            {!status || !ready ? (
              <Button onClick={handleConnect} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {status ? "Continue Stripe onboarding" : "Connect Stripe account"}
              </Button>
            ) : null}
            {status && (
              <>
                <Button
                  variant="default"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const { url } = await loginLink();
                      openStripeUrl(url, "Stripe dashboard ready");
                    } catch (e: any) {
                      toast.error(e.message ?? "Could not open Stripe dashboard");
                    } finally { setBusy(false); }
                  }}
                  disabled={busy}
                >
                  Manage bank & payouts
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
                    if (aal?.currentLevel !== "aal2") { setNeedMfa(true); return; }
                    setBusy(true);
                    try {
                      const origin = window.location.origin;
                      const { url } = await updateLink({
                        data: {
                          returnUrl: `${origin}/payouts?from=stripe`,
                          refreshUrl: `${origin}/payouts`,
                        },
                      });
                      openStripeUrl(url, "Account update ready");
                    } catch (e: any) {
                      toast.error(e.message ?? "Could not start update");
                    } finally { setBusy(false); }
                  }}
                  disabled={busy}
                >
                  Update account details
                </Button>
                <Button variant="outline" onClick={handleSync} disabled={busy}>
                  Refresh status
                </Button>
                {needMfa && (
                  <div className="basis-full pt-2">
                    <TwoStepVerify reason="For your protection, changing bank or payout details needs a code from an authenticator app." onVerified={() => { setNeedMfa(false); toast.success("Verified — tap Update account details again."); }} />
                  </div>
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <PayoutBreakdown />
    </div>
    </SellerVerificationGate>
    </SellerAgreementGate>
    </AppShell>
  );
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
      ) : (
        <AlertCircle className="h-4 w-4 text-amber-500" />
      )}
      <span className={ok ? "" : "text-muted-foreground"}>{label}</span>
    </div>
  );
}
