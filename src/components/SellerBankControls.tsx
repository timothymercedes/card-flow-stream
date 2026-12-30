import { useOwnerSellerInspection, refuseSellerInspectionWrite } from "@/lib/ownerSellerPreview";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { sellerConnectReady } from "@/lib/connectStatus";
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { createConnectOnboardingLink, syncConnectAccountStatus, getMyConnectStatus, createConnectLoginLink, createConnectUpdateLink, getConnectEnvironment } from '@/lib/stripe-connect.functions';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { TwoStepVerify } from '@/components/security/TwoStepVerify';

/** Stripe connection and bank management only; balances come from SellerEarningsHub, never duplicated here. */
export function SellerBankControls() {
  const inspection = useOwnerSellerInspection();
  useTxLanguage();
  const getStatus = useServerFn(getMyConnectStatus), sync = useServerFn(syncConnectAccountStatus), createLink = useServerFn(createConnectOnboardingLink), loginLink = useServerFn(createConnectLoginLink), updateLink = useServerFn(createConnectUpdateLink), getEnvironment = useServerFn(getConnectEnvironment);
  const [status, setStatus] = useState<any>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [needMfa, setNeedMfa] = useState(false);
  const [mode, setMode] = useState<{ environment: 'test' | 'live'; ready: boolean } | null>(null);
  const refresh = async () => { if (inspection) { setLoading(false); return; } setLoading(true); try { setStatus(await getStatus()); } catch { setStatus(null); } finally { setLoading(false); } };
  useEffect(() => { if (inspection) { setLoading(false); return; } getEnvironment().then(setMode).catch(() => setMode(null)); void refresh(); }, []);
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
    <CardHeader><CardTitle className="flex flex-wrap items-center justify-between gap-2">{tx("Bank & Stripe Express")}{ready ? <Badge className="border-primary/30 bg-primary/10 text-primary"><CheckCircle2 />{tx("Active · manually controlled")}</Badge> : status ? <Badge variant="secondary"><AlertCircle />{tx("Incomplete")}</Badge> : <Badge variant="outline">{inspection ? "Unavailable in inspection" : tx("Not connected")}</Badge>}</CardTitle><CardDescription>{tx("Manage your own bank details and payout history in Stripe Express. Eligible withdrawals are requested here in PullBid Live and processed automatically without Owner or Admin approval.")}</CardDescription></CardHeader>
    <CardContent className="space-y-4">{inspection && <p role="status">Bank details and Stripe actions are not loaded in read-only Owner inspection. Stripe remains sandbox.</p>}
      {mode?.environment === 'test' && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"><strong>{tx("Stripe test mode.")}</strong> {tx("No real bank details or real funds are used.")} {tx("This preview shows a separate test payout account. Your real payout account and its verification are shown only on pullbidlive.com.")}</p>}
      {loading ? <Loader2 className="animate-spin text-muted-foreground" /> : <>
        {status && <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"><StatusRow label={tx("Charges enabled")} ok={!!status.charges_enabled} /><StatusRow label={tx("Payouts enabled")} ok={!!status.payouts_enabled} /><StatusRow label={tx("Details submitted")} ok={!!status.details_submitted} />{typeof status.transfers_active === 'boolean' && <StatusRow label={tx("Can receive transfers")} ok={status.transfers_active} />}{statusLabel && <p className="col-span-2 text-muted-foreground sm:col-span-4">{tx("Status:")} <span className="font-medium text-foreground">{tx(statusLabel)}</span> {tx("· Deliveries:")} <span className="font-medium text-foreground">{status.deliveries_count ?? 0}</span></p>}</div>}
        <div className="flex flex-wrap gap-2">{(!status || !ready) && <Button onClick={handleConnect} disabled={!!inspection || busy}>{busy && <Loader2 className="animate-spin" />}{tx(status ? 'Continue Stripe onboarding' : 'Connect Stripe account')}</Button>}{status && <><Button onClick={async () => { refuseSellerInspectionWrite(inspection); setBusy(true); try { const { url } = await loginLink(); openStripeUrl(url, 'Stripe dashboard ready'); } catch (e: any) { toast.error(memberErrorText(e, 'Could not open Stripe dashboard')); } finally { setBusy(false); } }} disabled={!!inspection || busy}>{tx("Manage bank & payouts")}</Button><Button variant="outline" onClick={async () => { refuseSellerInspectionWrite(inspection); const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(); if (aal?.currentLevel !== 'aal2') { setNeedMfa(true); return; } setBusy(true); try { const origin = window.location.origin; const { url } = await updateLink({ data: { returnUrl: `${origin}/payouts?from=stripe`, refreshUrl: `${origin}/payouts` } }); openStripeUrl(url, 'Account update ready'); } catch (e: any) { toast.error(memberErrorText(e, 'Could not start update')); } finally { setBusy(false); } }} disabled={!!inspection || busy}>{tx("Update account details")}</Button><Button variant="outline" onClick={handleSync} disabled={!!inspection || busy}>{tx("Refresh status")}</Button></>}</div>
        {needMfa && <TwoStepVerify reason={tx("For your protection, changing bank or payout details needs a code from an authenticator app.")} onVerified={() => { setNeedMfa(false); toast.success(tx("Verified — tap Update account details again.")); }} />}
      </>}
    </CardContent>
  </Card>;
}
function StatusRow({ label, ok }: { label: string; ok: boolean }) { return <div className="flex items-center gap-2">{ok ? <CheckCircle2 className="size-4 text-primary" /> : <AlertCircle className="size-4 text-warning" />}<span className={ok ? '' : 'text-muted-foreground'}>{label}</span></div>; }
