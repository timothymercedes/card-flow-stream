// Owner shipping management: the two postage providers side by side. Status is shown to the Owner and Admins;
// spending, wallet balances and the on/off switches belong to the Owner only. Unknown figures show a dash.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getShippingProvidersFn, setShippingProviderFn } from "@/lib/shippingProviders.functions";

type Report = NonNullable<Awaited<ReturnType<typeof getShippingProvidersFn>>>;
const usd = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const MODE: Record<string, string> = { test: "Test (no real postage)", production: "Real postage", missing: "No key stored", unknown: "Unrecognised key" };
const FAILURE: Record<string, string> = {
  shipping_provider_failed: "Provider refused a label", shipping_provider_outcome_unknown: "Label outcome not confirmed — order locked",
  shipping_provider_failover_blocked: "Backup blocked: first label may exist", envelope_postage_not_recorded: "Envelope postage not written to history",
  envelope_address_not_recorded: "Envelope addresses need reconciliation", label_cost_not_recorded: "Label cost not recorded", label_refund_not_recorded: "Label refund not recorded", shipping_ledger_not_recorded: "Shipping ledger line not written",
};

export function ShippingProvidersCard() {
  const read = useServerFn(getShippingProvidersFn), save = useServerFn(setShippingProviderFn);
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => read().then((v) => { if (v) setR(v); else setErr("Not allowed"); }).catch(() => setErr("Shipping providers could not be read."));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  async function toggle(provider: "easypost" | "shippo", name: string, enabled: boolean) {
    const reason = window.prompt(`${enabled ? "Switch on" : "Switch off"} ${name} for new postage? Orders and labels already made are not changed. Reason:`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      const res = await save({ data: { provider, enabled, reason: reason.trim() } });
      if (res.ok) { toast.success(`${name} ${enabled ? "switched on" : "switched off"} for new postage.`); await load(); } else toast.error(res.error);
    } catch { toast.error("The change could not be saved."); } finally { setBusy(false); }
  }

  return (
    <Card className="p-4" data-testid="shipping-providers">
      <h2 className="mb-1 font-semibold">Shipping providers</h2>
      <p className="mb-3 text-xs text-muted-foreground">EasyPost is the only provider for new platform postage. Shippo records stay available for historical labels, refunds and tracking; no new Shippo postage is offered.</p>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {!r && !err && <p className="text-sm text-muted-foreground">Checking…</p>}
      {r && <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          {r.providers.map((p) => (
            <div key={p.provider} data-testid={`provider-${p.provider}`} className="space-y-1 rounded-lg border border-border p-3 text-sm">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <p className="truncate font-semibold">{p.name}</p>
                <span className={`rounded px-2 py-0.5 text-xs font-bold ${p.enabled ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"}`}>{p.enabled ? "On" : "Off"}</span>
              </div>
              <p className="text-xs text-muted-foreground">{p.role}</p>
              <p>Mode: <strong>{MODE[p.mode] ?? p.mode}</strong></p>
              <p>Reachable: <strong>{p.reachable ? "Yes" : "No"}</strong></p>
              <p>Tracking updates secret: <strong>{p.trackingSecretSet ? "Set" : "Missing"}</strong></p>
              <p>Wallet balance: <strong>{usd(p.walletCents)}</strong> <span className="text-xs text-muted-foreground">{p.walletNote}</span></p>
              {p.spend ? <>
                <p>Real postage bought: <strong>{usd(p.spend.production.boughtCents)}</strong> on {p.spend.production.labels} label{p.spend.production.labels === 1 ? "" : "s"}; refunded <strong>{usd(p.spend.production.refundedCents)}</strong></p>
                <p className="text-xs text-muted-foreground">Test postage (no money): {usd(p.spend.test.boughtCents)} on {p.spend.test.labels} label{p.spend.test.labels === 1 ? "" : "s"}; refunded {usd(p.spend.test.refundedCents)}</p>
              </> : <p className="text-xs text-muted-foreground">{r.isOwner ? "Postage spending could not be read." : "Postage spending is shown to the Owner only."}</p>}
              {r.isOwner && p.provider === "easypost" && <Button size="sm" variant="outline" disabled={busy} onClick={() => toggle(p.provider, p.name, !p.enabled)}>{p.enabled ? `Switch ${p.name} off` : `Switch ${p.name} on`}</Button>}
            </div>
          ))}
        </div>
        {!r.settingsInstalled && <p className="rounded bg-amber-500/10 p-2 text-xs text-amber-500">The on/off switches could not be found in the database, so EasyPost availability must be checked before new postage.</p>}
        <div className="grid gap-3 text-sm md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Failed provider transactions (30 days, open)</h3>
            {r.failures === null ? <p className="text-muted-foreground">Could not be read.</p> : r.failures.length === 0 ? <p className="text-muted-foreground">None.</p> : <ul className="max-h-40 space-y-1 overflow-auto text-xs">
              {r.failures.map((f) => <li key={f.id} className="break-words">{new Date(f.at).toLocaleString()} · {FAILURE[f.kind] ?? f.kind}{f.provider ? ` · ${f.provider}` : ""}{f.orderId ? ` · order ${f.orderId.slice(0, 8)}` : ""}</li>)}
            </ul>}
          </div>
          <div>
            <h3 className="font-semibold">Reconciliation</h3>
            {r.reconciliation ? <>
              <p>Postage purchases the ledger should hold: <strong>{r.reconciliation.purchasesRecorded}</strong></p>
              <p>Of those, found in the shipping ledger: <strong>{r.reconciliation.ledgerLines}</strong></p>
              <p>Purchases without a ledger line: <strong className={r.reconciliation.missing ? "text-destructive" : ""}>{r.reconciliation.missing}</strong></p>
              <p className="text-xs text-muted-foreground">Since {new Date(r.reconciliation.since).toLocaleDateString()}, when the shipping ledger began. Giveaway labels (paid by the host) and orders paid before that date are not counted.{r.reconciliation.complete ? "" : " Only the newest 2,000 purchases were compared."}</p>
            </> : <p className="text-muted-foreground">Could not be read.</p>}
          </div>
        </div>
      </div>}
    </Card>
  );
}
