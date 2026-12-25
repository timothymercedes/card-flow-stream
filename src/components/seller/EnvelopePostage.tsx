/**
 * Prepaid USPS letter postage for an envelope order, bought by PullBid Live through EasyPost: the seller needs no
 * stamp and no shipping account. Printing postage never marks the order shipped; the seller still confirms mailing.
 * The seller describes the finished envelope (weight, size, thickness, whether it bends): that decides whether it
 * is a letter at all and whether USPS's non-machinable surcharge applies.
 */
import { useEffect, useState } from "react";
import { Stamp } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { buyEnvelopePostageFn, envelopeBundleMatesFn, envelopePostageAccessFn, refundEnvelopePostageFn, reprintEnvelopePostageFn } from "@/lib/shippingProviders.functions";
import { tx } from "@/lib/phase2Text";

type Field = "weightOz" | "lengthIn" | "heightIn" | "thicknessIn";
const FIELDS: { key: Field; label: string; step: string }[] = [
  { key: "weightOz", label: "Weight (oz)", step: "0.1" }, { key: "lengthIn", label: "Length (in)", step: "0.1" },
  { key: "heightIn", label: "Height (in)", step: "0.1" }, { key: "thicknessIn", label: "Thickness (in)", step: "0.01" },
];

export function EnvelopePostage({ orderId, onPrinted, returnAddressId = null }: { orderId: string; onPrinted: (printed: boolean) => void; returnAddressId?: string | null }) {
  const access = useServerFn(envelopePostageAccessFn), buy = useServerFn(buyEnvelopePostageFn), reprint = useServerFn(reprintEnvelopePostageFn), refund = useServerFn(refundEnvelopePostageFn), loadMates = useServerFn(envelopeBundleMatesFn);
  const [state, setState] = useState<{ available: boolean; test: boolean } | null>(null);
  const [labelUrl, setLabelUrl] = useState<string | null>(null);
  const [v, setV] = useState<Record<Field, string>>({ weightOz: "", lengthIn: "", heightIn: "", thicknessIn: "" });
  const [bends, setBends] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  // The same buyer's other envelope orders: the seller chooses which ones go in this envelope on the same postage.
  const [mates, setMates] = useState<{ id: string; title: string | null; orderNumber: string | null }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    access().then(async (a) => {
      if (!live) return;
      setState({ available: a.available, test: a.test });
      if (!a.available) return;
      // Postage already printed for this order is shown again; this buys nothing.
      const r = await reprint({ data: { orderId } }).catch(() => null);
      if (live && r?.ok && r.labelUrl) { setLabelUrl(r.labelUrl); onPrinted(true); return; }
      const m = await loadMates({ data: { orderId } }).catch(() => []);
      if (live) setMates(m);
    }).catch(() => { if (live) setState({ available: false, test: false }); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  if (!state?.available) return null;
  const open = (url: string) => { if (!window.open(url, "_blank", "noopener")) toast.error(tx("Your browser blocked the new window. Use Open postage.")); };
  const print = async () => {
    const n = Object.fromEntries(FIELDS.map((f) => [f.key, Number(v[f.key])])) as Record<Field, number>;
    if (bends === null || FIELDS.some((f) => !(n[f.key] > 0))) { toast.error(tx("Enter the weight, length, height and thickness, and say whether the envelope bends.")); return; }
    setBusy(true);
    try {
      const r = await buy({ data: { orderId, ...n, rigid: !bends, ...(picked.length ? { withOrderIds: picked } : {}), ...(returnAddressId ? { returnAddressId } : {}) } });
      if (!r.ok) { toast.error(r.error); return; }
      setLabelUrl(r.labelUrl); onPrinted(true); open(r.labelUrl);
    } catch { toast.error(tx("Please try again.")); } finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      const r = await refund({ data: { orderId } });
      if (!r.ok) { toast.error(r.error); return; }
      setLabelUrl(null); onPrinted(false); toast.message(tx("Postage refund requested. You can choose another shipping option."));
    } catch { toast.error(tx("Please try again.")); } finally { setBusy(false); }
  };
  const input = "h-9 w-full rounded-md border border-border bg-background px-2 text-xs";
  return (
    <div data-testid="envelope-postage" className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <p className="flex items-center gap-1.5 text-xs font-bold"><Stamp className="h-4 w-4 text-primary" /> {tx("Prepaid envelope postage")}</p>
      {state.test && <p data-testid="envelope-postage-test" className="rounded bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-300">{tx("Test postage — not valid for mailing. It is for checking only.")}</p>}
      {labelUrl ? (
        <>
          <p className="text-[11px] leading-snug text-muted-foreground">{tx("Postage printed. Attach it to the envelope, then confirm when it is mailed.")}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a data-testid="envelope-postage-open" href={labelUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{tx("Open postage")}</a>
            <button type="button" data-testid="envelope-postage-cancel" disabled={busy} onClick={cancel} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted disabled:opacity-50">{tx("Cancel unused postage")}</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[11px] leading-snug text-muted-foreground">{tx("Print USPS letter postage for this envelope. No stamp is needed.")} {tx("Measure the finished, sealed envelope. If the details are wrong and USPS charges more, the extra postage is yours to pay.")}</p>
          {mates.length > 0 && (
            <div data-testid="envelope-bundle" className="space-y-1 rounded-md bg-background/60 p-2 text-xs">
              <p className="font-semibold">{tx("This buyer has other envelope orders going to the same address. Tick the ones you are putting in this envelope: one postage covers them all.")}</p>
              {mates.map((m) => (
                <label key={m.id} className="flex items-center gap-2">
                  <input type="checkbox" data-testid={`envelope-mate-${m.id}`} checked={picked.includes(m.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id))} className="h-4 w-4 accent-primary" />
                  <span className="min-w-0 truncate">{m.orderNumber ? `${m.orderNumber} · ` : ""}{m.title || tx("Order")}</span>
                </label>
              ))}
              <p className="text-[11px] text-muted-foreground">{tx("Weigh and measure the envelope with every ticked order inside. Each order still needs your mailing confirmation.")}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FIELDS.map((f) => (
              <label key={f.key} className="space-y-1 text-[11px] text-muted-foreground">
                <span>{tx(f.label)}</span>
                <input data-testid={`envelope-${f.key}`} type="number" inputMode="decimal" min="0" step={f.step} value={v[f.key]} onChange={(e) => setV((s) => ({ ...s, [f.key]: e.target.value }))} className={input} />
              </label>
            ))}
          </div>
          <div className="grid gap-1 text-xs">
            <label className="flex items-center gap-2"><input type="radio" name={`bend-${orderId}`} data-testid="envelope-bends" checked={bends === true} onChange={() => setBends(true)} className="accent-primary" /> {tx("The packed envelope bends easily")}</label>
            <label className="flex items-center gap-2"><input type="radio" name={`bend-${orderId}`} data-testid="envelope-stiff" checked={bends === false} onChange={() => setBends(false)} className="accent-primary" /> {tx("The packed envelope is stiff and does not bend")}</label>
          </div>
          <button type="button" data-testid="envelope-postage-print" disabled={busy} onClick={print} className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">{busy ? tx("Printing…") : tx("Print prepaid postage")}</button>
        </>
      )}
    </div>
  );
}
