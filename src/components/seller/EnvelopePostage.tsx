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
import { buyEnvelopePostageFn, quoteEnvelopePostageFn, envelopeBundleMatesFn, envelopePostageAccessFn, refundEnvelopePostageFn, reprintEnvelopePostageFn } from "@/lib/shippingProviders.functions";
import { tx } from "@/lib/phase2Text";
import { envelopeEstimate } from "@/lib/shippingRules";

type Field = "weightOz" | "lengthIn" | "heightIn" | "thicknessIn";
const FIELDS: { key: Field; label: string; step: string }[] = [
  { key: "weightOz", label: "Weight (oz)", step: "0.1" }, { key: "lengthIn", label: "Length (in)", step: "0.1" },
  { key: "heightIn", label: "Height (in)", step: "0.1" }, { key: "thicknessIn", label: "Thickness (in)", step: "0.01" },
];

export function EnvelopePostage({ orderId, onPrinted, returnAddressId = null, quantity = 1 }: { orderId: string; onPrinted: (printed: boolean) => void; returnAddressId?: string | null; quantity?: number | null }) {
  const access = useServerFn(envelopePostageAccessFn), buy = useServerFn(buyEnvelopePostageFn), quote = useServerFn(quoteEnvelopePostageFn), reprint = useServerFn(reprintEnvelopePostageFn), refund = useServerFn(refundEnvelopePostageFn), loadMates = useServerFn(envelopeBundleMatesFn);
  const [state, setState] = useState<{ available: boolean; test: boolean; reason: string | null } | null>(null);
  // The real price for the details entered. Any change to the details clears it, so the price shown is always the price bought.
  const [price, setPrice] = useState<{ amountUsd: string; nonmachinable: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [labelUrl, setLabelUrl] = useState<string | null>(null);
  const [v, setV] = useState<Record<Field, string>>(() => {
    // Filled in with what this many items normally make; the seller confirms or corrects the finished envelope.
    const e = envelopeEstimate(Number(quantity) || 1);
    return { weightOz: String(e.weightOz), lengthIn: String(e.lengthIn), heightIn: String(e.heightIn), thicknessIn: String(e.thicknessIn) };
  });
  const [bends, setBends] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  // The same buyer's other envelope orders: the seller chooses which ones go in this envelope on the same postage.
  const [mates, setMates] = useState<{ id: string; title: string | null; orderNumber: string | null }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    access().then(async (a) => {
      if (!live) return;
      setState({ available: a.available, test: a.test, reason: a.reason });
      if (!a.available) return;
      // Postage already printed for this order is shown again; this buys nothing.
      const r = await reprint({ data: { orderId } }).catch(() => null);
      if (live && r?.ok && r.labelUrl) { setLabelUrl(r.labelUrl); onPrinted(true); return; }
      const m = await loadMates({ data: { orderId } }).catch(() => []);
      if (live) setMates(m);
    }).catch(() => { if (live) setState({ available: false, test: false, reason: "not_configured" }); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);
  useEffect(() => { setPrice(null); setProblem(null); }, [returnAddressId, picked]);

  if (!state) return <p data-testid="envelope-postage-checking" className="rounded-lg border border-border p-3 text-[11px] text-muted-foreground">{tx("Checking postage…")}</p>;
  if (!state.available) return (
    <p data-testid="envelope-postage-unavailable" role="status" className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 text-[11px] font-semibold leading-snug text-amber-200">
      {state.reason === "test_mode" ? tx("Prepaid envelope postage is being tested and is not open to sellers yet. Use your own stamp for now.") : tx("Prepaid envelope postage is not available right now. Use your own USPS stamp, or choose tracked shipping.")}
    </p>
  );
  const open = (url: string) => { if (!window.open(url, "_blank", "noopener")) toast.error(tx("Your browser blocked the new window. Use Open postage.")); };
  const details = () => {
    const n = Object.fromEntries(FIELDS.map((f) => [f.key, Number(v[f.key])])) as Record<Field, number>;
    const missing = [...FIELDS.filter((f) => !(n[f.key] > 0)).map((f) => tx(f.label)), ...(bends === null ? [tx("whether the envelope bends")] : [])];
    if (missing.length) { setProblem(tx("Still needed: {{list}}", { list: missing.join(", ") })); return null; }
    return { orderId, ...n, rigid: !bends, ...(picked.length ? { withOrderIds: picked } : {}), ...(returnAddressId ? { returnAddressId } : {}) };
  };
  /** The real USPS price for these details. Buys nothing. */
  const check = async () => {
    const d = details(); if (!d) return;
    setBusy(true); setProblem(null);
    try {
      const r = await quote({ data: d });
      if (!r.ok) { setPrice(null); setProblem(r.error); return; }
      setPrice({ amountUsd: r.amountUsd, nonmachinable: r.nonmachinable });
    } catch { setProblem(tx("Please try again.")); } finally { setBusy(false); }
  };
  const print = async () => {
    const d = details(); if (!d || !price) return;
    if (!window.confirm(tx("Generate this label for ${{amount}}? This buys real USPS postage.", { amount: price.amountUsd }))) return;
    setBusy(true); setProblem(null);
    try {
      const r = await buy({ data: d });
      if (!r.ok) { setProblem(r.error); return; }
      setLabelUrl(r.labelUrl); onPrinted(true); open(r.labelUrl);
    } catch { setProblem(tx("Please try again.")); } finally { setBusy(false); }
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
            <a data-testid="envelope-postage-open" href={labelUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{tx("Print / Download label")}</a>
            <button type="button" data-testid="envelope-postage-cancel" disabled={busy} onClick={cancel} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted disabled:opacity-50">{tx("Cancel unused postage")}</button>
          </div>
          <p className="text-[11px] text-muted-foreground">{tx("Reprinting never buys postage again.")}</p>
        </>
      ) : (
        <>
          <p className="text-[11px] leading-snug text-muted-foreground">{tx("Print USPS letter postage for this envelope. No stamp is needed.")} {tx("The details below are filled in with a typical envelope for this order. Correct anything that differs from your finished, sealed envelope.")} {tx("Measure the finished, sealed envelope. If the details are wrong and USPS charges more, the extra postage is yours to pay.")}</p>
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
                <input data-testid={`envelope-${f.key}`} type="number" inputMode="decimal" min="0" step={f.step} value={v[f.key]} onChange={(e) => { setV((s) => ({ ...s, [f.key]: e.target.value })); setPrice(null); setProblem(null); }} className={input} />
              </label>
            ))}
          </div>
          <div className="grid gap-1 text-xs">
            <label className="flex items-center gap-2"><input type="radio" name={`bend-${orderId}`} data-testid="envelope-bends" checked={bends === true} onChange={() => { setBends(true); setPrice(null); setProblem(null); }} className="accent-primary" /> {tx("The packed envelope bends easily")}</label>
            <label className="flex items-center gap-2"><input type="radio" name={`bend-${orderId}`} data-testid="envelope-stiff" checked={bends === false} onChange={() => { setBends(false); setPrice(null); setProblem(null); }} className="accent-primary" /> {tx("The packed envelope is stiff and does not bend")}</label>
          </div>
          {problem && <p data-testid="envelope-postage-problem" role="alert" className="rounded-md bg-destructive/15 px-2 py-1.5 text-[11px] font-semibold leading-snug text-destructive">{problem}</p>}
          {price ? (
            <>
              <p data-testid="envelope-postage-price" className="rounded-md bg-background/60 px-2 py-1.5 text-xs font-semibold leading-snug">
                {tx("Postage for this envelope: ${{amount}} (USPS First-Class letter). Nothing is bought until you generate the label.", { amount: price.amountUsd })}
                {price.nonmachinable ? ` ${tx("This envelope is stiff or thick, so USPS adds its non-machinable surcharge. It is included in this price.")}` : ""}
              </p>
              <button type="button" data-testid="envelope-postage-print" disabled={busy} onClick={print} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy ? tx("Generating…") : tx("Generate Shipping Label · ${{amount}}", { amount: price.amountUsd })}</button>
            </>
          ) : (
            <button type="button" data-testid="envelope-postage-quote" disabled={busy} onClick={check} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy ? tx("Checking the price…") : tx("Show postage cost")}</button>
          )}
        </>
      )}
    </div>
  );
}

/** A mailed envelope's original EasyPost postage, opened again from EasyPost. Buys nothing and shows nothing when none was bought here. */
export function EnvelopeLabelReprint({ orderId }: { orderId: string }) {
  const reprint = useServerFn(reprintEnvelopePostageFn);
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    reprint({ data: { orderId } }).then((r) => { if (!live) return; if (r.ok) setUrl(r.labelUrl); else setProblem(r.error); }).catch(() => undefined);
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);
  if (problem) return <p role="alert" className="mt-1 text-[11px] font-semibold text-destructive">{problem}</p>;
  if (!url) return null;
  return <a data-testid="envelope-label-reprint" href={url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary">{tx("Print / Download label")}</a>;
}
