import { formatDelay } from "@/lib/carrierTimeline";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useOwnerSellerInspection } from "@/lib/ownerSellerPreview";
import { SellerShippingQueue } from "./SellerShippingQueue";
import { SmartScanPhoto } from "./SmartScanPhoto";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { PANELS, PANEL_LABEL, StoreEditorPanel, type PanelKey } from "./store-editor/StoreEditorPanels";
import { DEFAULT_LOOK } from "@/lib/storeAppearance";

/** Disable unknown actions by default; only explicitly marked inspection navigation can run. */
export function InspectionReadOnlyBoundary({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current; if (!el) return;
    const disable = () => {
      el.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("button,input,select,textarea").forEach(control => {
        const close = control.closest('[role="dialog"]') && control.tagName === "BUTTON" && (control.getAttribute("aria-label") === "Close" || control.textContent?.trim() === "Close");
        if (!close && !control.hasAttribute("data-inspection-safe")) { control.disabled = true; control.title = "Read-only Owner inspection"; }
      });
    };
    disable(); const observer = new MutationObserver(disable); observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return <div ref={root} onClickCapture={event => {
    const target = event.target as HTMLElement;
    const action = target.closest("button,a,input,select,textarea");
    const dialogClose = action?.closest('[role="dialog"]') && action.tagName === "BUTTON" && (action.getAttribute("aria-label") === "Close" || action.textContent?.trim() === "Close");
    if (action && !dialogClose && !action.hasAttribute("data-inspection-safe")) { event.preventDefault(); event.stopPropagation(); }
  }}>{children}</div>;
}
export function OwnerInspectionShipment() {
  const data = useOwnerSellerInspection();
  const [label, setLabel] = useState<string | null>(null), [error, setError] = useState("");
  useEffect(() => () => { if (label) URL.revokeObjectURL(label); }, [label]);
  if (!data) return null;
  const s = data.shipment;
  const loadLabel = async () => {
    setError("");
    const { data: auth } = await supabase.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Sign in again to inspect the label."); return; }
    const response = await fetch("/api/owner-inspection-label", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
    if (!response?.ok) { setError("The existing label could not be loaded. No purchase was attempted."); return; }
    setLabel(URL.createObjectURL(await response.blob()));
  };
  return <div className="space-y-4">
    <SellerShippingQueue />
    <section className="pb-panel space-y-3 p-4" aria-label="Authorized shipment evidence">
      <h2 className="font-bold">Existing authorized USPS shipment</h2>
      <p className="break-all text-sm">Tracking: {s?.tracking ?? "Unavailable"}</p>
      <p className="text-sm">Label purchase: {s?.purchaseState ?? "Unavailable"} · {s?.costCents != null ? `$${(s.costCents / 100).toFixed(2)} ${s.currency ?? ""}` : "Cost unavailable"}</p>
      <p className="text-sm">Carrier tracking registration: {s?.trackingRegistered === true ? "Registered" : "Unconfirmed"}</p>
      <p className="text-sm">Preparation and carrier status come from the saved order above. A saved scan never proves carrier acceptance, delivery or payout eligibility.</p>
      <div aria-label="Genuine carrier timeline">
        <h3 className="font-semibold">Carrier timeline</h3>
        {data.timeline == null ? <p role="status" className="text-sm">The carrier timeline could not be read. No empty result was substituted.</p>
          : !data.timeline.length ? <p className="text-sm">No carrier scans recorded yet.</p>
          : <ul className="space-y-2 text-sm">{data.timeline.map(t => <li key={t.id} className="rounded-lg border border-border p-2">
              <p className="font-medium">{t.message ?? t.status}{t.location ? ` · ${t.location}` : ""}</p>
              <p className="text-xs text-muted-foreground">Carrier scan: {t.carrierAt ? new Date(t.carrierAt).toLocaleString() : "—"} · Update received: {t.receivedAt ? `${new Date(t.receivedAt).toLocaleString()} (+${formatDelay(t.receiveDelayMs)})` : "—"} · Recorded on order: {new Date(t.processedAt).toLocaleString()} (+{formatDelay(t.processDelayMs)})</p>
            </li>)}</ul>}
      </div>
      <Button data-inspection-safe disabled={!s?.labelAvailable} onClick={() => void loadLabel()}>View purchased USPS label</Button>
      {error && <p role="alert">{error}</p>}
      {data.evidence.map(e => <div key={e.id} className="space-y-2"><p className="break-all text-xs">{e.reference} · {e.status} · {new Date(e.verifiedAt).toLocaleString()}</p><SmartScanPhoto evidenceId={e.id} reference={e.reference} verifiedAt={e.verifiedAt} />{e.canOriginal && <SmartScanPhoto evidenceId={e.id} version="original" reference={`${e.reference} — original`} verifiedAt={e.verifiedAt} />}</div>)}
      {!data.evidence.length && <p>No authorized saved scan is available.</p>}
    </section>
    <Dialog open={!!label} onOpenChange={open => { if (!open) { if (label) URL.revokeObjectURL(label); setLabel(null); } }}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>Purchased USPS label — read-only</DialogTitle></DialogHeader>{label && <><iframe title="Existing purchased USPS label" src={label} className="h-[65dvh] w-full" /><a data-inspection-safe href={label} target="_blank" rel="noopener noreferrer">Open existing label PDF</a></>}</DialogContent></Dialog>
  </div>;
}
export function OwnerInspectionCustomization({ initialPanel = "identity" }: { initialPanel?: PanelKey }) {
  const data = useOwnerSellerInspection(); const [panel, setPanel] = useState<PanelKey>(initialPanel);
  if (!data) return null;
  const d = data.design, draft = d.draft ?? { identity: d.identity, look: d.published ?? DEFAULT_LOOK };
  return <section className="space-y-3" aria-label="Read-only store customization">
    <h2 className="text-lg font-bold">Store customization & seller settings</h2>
    <p className="text-sm text-muted-foreground">Actual Store Editor controls. Your account’s saved values are shown; where no design exists, standard defaults are labeled, not saved. Uploads, edits and publishing are unavailable.</p>
    {!d.published && !d.draft && <p role="status">No saved store design — standard defaults only.</p>}
    <label className="block text-sm">Store Editor section<select data-inspection-safe aria-label="Store Editor section" value={panel} onChange={e => setPanel(e.target.value as PanelKey)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3">{PANELS.map(p => <option key={p} value={p}>{PANEL_LABEL[p]}</option>)}</select></label>
    <fieldset disabled className="min-w-0 space-y-3"><legend className="mb-2 font-semibold">{PANEL_LABEL[panel]} · read-only</legend><StoreEditorPanel panel={panel} draft={draft} published={{ identity: d.identity, look: d.published ?? DEFAULT_LOOK }} listings={d.listings} userId={data.viewerId} shopName={d.shopName} username={d.username} publishedAt={d.publishedAt} setLook={() => {}} setIdentity={() => {}} tryTemplate={null} onTryTemplate={() => {}} onApplyTemplate={() => {}} /></fieldset>
  </section>;
}
