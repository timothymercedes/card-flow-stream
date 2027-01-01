import { useOwnerSellerInspection, refuseSellerInspectionWrite } from "@/lib/ownerSellerPreview";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { sellerConnectReady } from "@/lib/connectStatus";
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { createConnectOnboardingLink, syncConnectAccountStatus, getMyConnectStatus, createConnectLoginLink, createConnectUpdateLink, getConnectEnvironment, getMyPayoutDestination } from '@/lib/stripe-connect.functions';
import { payoutDestinationLabel, type PayoutDestination } from '@/lib/payoutDestination';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { TwoStepVerify } from '@/components/security/TwoStepVerify';
import { claimsOfToken, twoStepFresh } from '@/lib/twoStepFresh';

/** Whether an authenticator code was entered in the last 15 minutes of this sign-in. The server checks again. */
async function recentlyVerified(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return twoStepFresh(claimsOfToken(data.session?.access_token));
}

/** Stripe connection and bank management only; balances come from SellerEarningsHub, never duplicated here. */
export function SellerBankControls() {
  const inspection = useOwnerSellerInspection();
  useTxLanguage();
  const getStatus = useServerFn(getMyConnectStatus), sync = useServerFn(syncConnectAccountStatus), createLink = useServerFn(createConnectOnboardingLink), loginLink = useServerFn(createConnectLoginLink), updateLink = useServerFn(createConnectUpdateLink), getEnvironment = useServerFn(getConnectEnvironment), readDestination = useServerFn(getMyPayoutDestination);
  const [status, setStatus] = useState<any>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [needMfa, setNeedMfa] = useState<null | 'manage' | 'update'>(null);
  const [destination, setDestination] = useState<({ state: 'ok' } & PayoutDestination) | { state: 'none' | 'unavailable' } | null>(null);
  const [mode, setMode] = useState<{ environment: 'test' | 'live'; ready: boolean } | null>(null);
  const refresh = async () => { if (inspection) { setLoading(false); return; } setLoading(true); try { setStatus(await getStatus()); } catch { setStatus(null); } finally { setLoading(false); } };
  useEffect(() => { if (inspection) { setLoading(false); return; } getEnvironment().then(setMode).catch(() => setMode(null)); readDestination().then(setDestination).catch(() => setDestination({ state: 'unavailable' })); void refresh(); }, []);
  useEffect(() => { if (inspection) return; if (new URLSearchParams(window.location.search).get('from') === 'stripe') void handleSync(); }, []);
  const openStripeUrl = (url: string, label: string) => {
    try { const opened = window.open(url, '_blank', 'noopener,noreferrer'); if (opened) return; } catch { /* use a user-initiated link below */ }
    toast(`${label} — click below to continue in a new tab`, { duration: 60000, action: { label: tx('Open Stripe'), onClick: () => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener,noreferrer'; document.body.appendChild(a); a.click(); a.remove(); } } });
  };
  async function handleConnect() { refuseSellerInspectionWrite(inspection); setBusy(true); try { const origin = window.location.origin; const { url } = await createLink({ data: { returnUrl: `${origin}/payouts?from=stripe`, refreshUrl: `${origin}/payouts` } }); openStripeUrl(url, 'Stripe onboarding ready'); } catch (e: any) { toast.error(memberErrorText(e, 'Could not start onboarding')); } finally { setBusy(false); } }
  async function handleSync() { refuseSellerInspectionWrite(inspection); setBusy(true); try { const result = await sync(); if ('error' in result) throw new Error(result.error); await refresh(); toast.success(tx("Account status updated")); } catch (e: any) { toast.error(memberErrorText(e, 'Sync failed')); } finally { setBusy(false); } }
  const ready = sellerConnectReady(status);
  const statusLabel = ({ incomplete: 'Setup not finished', pending: 'Stripe is reviewing your details', restricted: 'Stripe needs more information', complete: 'Ready to receive payouts' } as Record<string, string>)[String(status?.onboarding_status ?? '')];
  return <Card className="border-primary/25 bg-card/80">
    <CardHeader><CardTitle className="flex flex-wrap items-center justify-between gap-2">{tx("Bank & Stripe Express")}{ready ? <Badge className="border-primary/30 bg-primary/10 text-primary"><CheckCircle2 />{tx("Active · paid when you request")}</Badge> : status ? <Badge variant="secondary"><AlertCircle />{tx("Incomplete")}</Badge> : <Badge variant="outline">{inspection ? "Unavailable in inspection" : tx("Not connected")}</Badge>}</CardTitle><CardDescription>{tx("Manage your own bank details and payout history in Stripe Express. Eligible withdrawals are requested here in PullBid Live and processed automatically without Owner or Admin approval.")}</CardDescription></CardHeader>
    <CardContent className="space-y-4">{inspection && <p role="status">Bank details and Stripe actions are not loaded in read-only Owner inspection. Stripe remains sandbox.</p>}
      {mode?.environment === 'test' && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"><strong>{tx("Stripe test mode.")}</strong> {tx("No real bank details or real funds are used.")} {tx("This preview shows a separate test payout account. Your real payout account and its verification are shown only on pullbidlive.com.")}</p>}
      {loading ? <Loader2 className="animate-spin text-muted-foreground" /> : <>
        {status && <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"><StatusRow label={tx("Charges enabled")} ok={!!status.charges_enabled} /><StatusRow label={tx("Payouts enabled")} ok={!!status.payouts_enabled} /><StatusRow label={tx("Details submitted")} ok={!!status.details_submitted} />{typeof status.transfers_active === 'boolean' && <StatusRow label={tx("Can receive transfers")} ok={status.transfers_active} />}{statusLabel && <p className="col-span-2 text-muted-foreground sm:col-span-4">{tx("Status:")} <span className="font-medium text-foreground">{tx(statusLabel)}</span> {tx("· Deliveries:")} <span className="font-medium text-foreground">{status.deliveries_count ?? 0}</span></p>}</div>}
        {status && <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm" data-testid="payout-destination"><span className="text-muted-foreground">{tx("Withdrawals are paid to:")}</span> <span className="font-semibold">{destination === null ? tx("Loading…") : destination.state === 'ok' ? (payoutDestinationLabel(destination) ?? tx("No bank account or debit card on file yet")) : destination.state === 'none' ? tx("No bank account or debit card on file yet") : tx("Could not be read from the payment provider right now")}</span>{destination?.state === 'ok' && destination.kind && <span className="block text-xs text-muted-foreground">{tx("Standard bank payout, sent only when you request a withdrawal. Only the last four digits are ever shown.")}</span>}{destination?.state === 'unavailable' && <span className="mt-1 block text-xs text-muted-foreground">{tx("A withdrawal cannot be requested until the destination can be shown. Nothing is requested and no money moves meanwhile.")} <button type="button" data-testid="payout-destination-retry" className="inline-flex min-h-11 items-center font-semibold text-primary underline" onClick={() => { setDestination(null); readDestination().then(setDestination).catch(() => setDestination({ state: 'unavailable' })); }}>{tx("Check again")}</button></span>}</p>}
        <div className="flex flex-wrap gap-2">{(!status || !ready) && <Button onClick={handleConnect} disabled={!!inspection || busy}>{busy && <Loader2 className="animate-spin" />}{tx(status ? 'Continue Stripe onboarding' : 'Connect Stripe account')}</Button>}{status && <><Button onClick={async () => { refuseSellerInspectionWrite(inspection); if (!(await recentlyVerified())) { setNeedMfa('manage'); return; } setBusy(true); try { const { url } = await loginLink(); openStripeUrl(url, 'Stripe dashboard ready'); } catch (e: any) { toast.error(memberErrorText(e, 'Could not open Stripe dashboard')); } finally { setBusy(false); } }} disabled={!!inspection || busy}>{tx("Manage bank & payouts")}</Button><Button variant="outline" onClick={async () => { refuseSellerInspectionWrite(inspection); if (!(await recentlyVerified())) { setNeedMfa('update'); return; } setBusy(true); try { const origin = window.location.origin; const { url } = await updateLink({ data: { returnUrl: `${origin}/payouts?from=stripe`, refreshUrl: `${origin}/payouts` } }); openStripeUrl(url, 'Account update ready'); } catch (e: any) { toast.error(memberErrorText(e, 'Could not start update')); } finally { setBusy(false); } }} disabled={!!inspection || busy}>{tx("Update account details")}</Button><Button variant="outline" onClick={handleSync} disabled={!!inspection || busy}>{tx("Refresh status")}</Button></>}</div>
        {needMfa && <TwoStepVerify askAgain sensitive reason={tx("For your protection, changing bank or payout details needs a code from an authenticator app.")} onVerified={() => { const which = needMfa; setNeedMfa(null); toast.success(which === 'manage' ? tx("Verified — tap Manage bank & payouts again.") : tx("Verified — tap Update account details again.")); }} />}
        <p className="sr-only">{tx("For your protection, sign out and sign in again, then enter your authenticator code. This is asked once after two-step verification is set up.")}</p>
        <p className="text-xs text-muted-foreground">{tx("Seeing your balance and the masked destination needs no extra step. Opening bank or payout settings asks for an authenticator code entered in the last 15 minutes, and a notice is sent to your account each time.")}</p>
      </>}
    </CardContent>
  </Card>;
}
function StatusRow({ label, ok }: { label: string; ok: boolean }) { return <div className="flex items-center gap-2">{ok ? <CheckCircle2 className="size-4 text-primary" /> : <AlertCircle className="size-4 text-warning" />}<span className={ok ? '' : 'text-muted-foreground'}>{label}</span></div>; }
