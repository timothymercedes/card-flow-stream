import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { quoteTradeLabel, buyTradeLabel } from "@/lib/shippo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Printer } from "lucide-react";

type Rate = { objectId: string; provider: string; service: string; amount: string; days?: number };

export function TradeLabelBuyer({ tradeId, onDone }: { tradeId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [dims, setDims] = useState({ weightOz: "2", lengthIn: "7", widthIn: "5", heightIn: "1" });
  const [rates, setRates] = useState<Rate[]>([]);
  const [label, setLabel] = useState<{ labelUrl: string; trackingNumber: string; costUsd: number } | null>(null);
  const quote = useServerFn(quoteTradeLabel);
  const buy = useServerFn(buyTradeLabel);
  const q = useMutation({
    mutationFn: () => quote({ data: { tradeId, weightOz: Number(dims.weightOz), lengthIn: Number(dims.lengthIn), widthIn: Number(dims.widthIn), heightIn: Number(dims.heightIn) } }),
    onSuccess: (r) => setRates(r.rates as Rate[]),
  });
  const b = useMutation({
    mutationFn: (rateId: string) => buy({ data: { tradeId, rateId } }),
    onSuccess: (r) => { setLabel(r); onDone(); },
  });
  if (label) return <div className="space-y-1 text-sm" role="status">
    <p>Label bought for ${label.costUsd.toFixed(2)} · tracking {label.trackingNumber}</p>
    <a className="text-primary underline" href={label.labelUrl} target="_blank" rel="noreferrer">Print label</a>
  </div>;
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Printer className="mr-1 h-4 w-4" />Buy a shipping label</Button>;
  const field = (k: keyof typeof dims, label: string) => <Input aria-label={label} placeholder={label} inputMode="decimal" value={dims[k]} onChange={(e) => setDims({ ...dims, [k]: e.target.value })} className="w-24" />;
  return <div className="space-y-2 rounded-md border p-3 text-sm">
    <p className="font-medium">Package size</p>
    <div className="flex flex-wrap gap-2">{field("weightOz", "Weight (oz)")}{field("lengthIn", "Length (in)")}{field("widthIn", "Width (in)")}{field("heightIn", "Height (in)")}</div>
    <Button size="sm" disabled={q.isPending} onClick={() => q.mutate()}>Get rates</Button>
    {rates.length > 0 && <ul className="space-y-1">{rates.slice(0, 6).map((r) => <li key={r.objectId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span className="min-w-0 truncate">{r.provider} {r.service}{r.days ? ` · ${r.days}d` : ""}</span>
      <Button size="sm" variant="outline" disabled={b.isPending} onClick={() => b.mutate(r.objectId)}>Buy ${Number(r.amount).toFixed(2)}</Button>
    </li>)}</ul>}
    <p className="text-xs text-muted-foreground">Your saved card is charged for the label you print.</p>
    {(q.error || b.error) && <p role="alert" className="text-destructive">{(q.error || b.error)?.message}</p>}
  </div>;
}
