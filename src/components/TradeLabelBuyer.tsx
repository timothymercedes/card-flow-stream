import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { quoteTradeLabel, buyTradeLabel } from "@/lib/shippo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelActions } from "@/components/seller/LabelActions";

type Rate = { objectId: string; provider: string; service: string; amount: string; days?: number };
type Dims = { weightOz: string; lengthIn: string; widthIn: string; heightIn: string };
type Quote = { rates: Rate[]; parcel: { weightOz: number | null; lengthIn: number | null; widthIn: number | null; heightIn: number | null }; packageLabel: string | null; needsSize: boolean };
const EMPTY: Dims = { weightOz: "", lengthIn: "", widthIn: "", heightIn: "" };
const text = (n: number | null | undefined) => (Number(n) > 0 ? String(n) : "");

/**
 * A trader's own shipping label. The carrier price is fetched as soon as this shows, for a package worked out from
 * the items being sent; the trader only types a size to correct it, or a weight when the items have no typical one.
 * Nothing is bought until a price is pressed.
 */
export function TradeLabelBuyer({ tradeId, onDone }: { tradeId: string; onDone: () => void }) {
  const [typed, setTyped] = useState<Dims | null>(null);
  const [draft, setDraft] = useState<Dims>(EMPTY);
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState<{ labelUrl: string; trackingNumber: string; costUsd: number } | null>(null);
  const quote = useServerFn(quoteTradeLabel);
  const buy = useServerFn(buyTradeLabel);
  const qc = useQueryClient();
  const key = ["trade-label-quote", tradeId, typed] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: async () => (await quote({ data: { tradeId, ...(typed ? { weightOz: Number(typed.weightOz), lengthIn: Number(typed.lengthIn), widthIn: Number(typed.widthIn), heightIn: Number(typed.heightIn) } : {}) } })) as Quote,
    staleTime: 10 * 60 * 1000, retry: false, refetchOnWindowFocus: false,
  });
  const b = useMutation({
    mutationFn: (rateId: string) => buy({ data: { tradeId, rateId } }),
    onSuccess: (r) => { setLabel(r); onDone(); },
  });
  if (label) return <div className="space-y-1 text-sm" role="status">
    <p>Label bought for ${label.costUsd.toFixed(2)} · tracking {label.trackingNumber}</p>
    <LabelActions tradeId={tradeId} compact />
  </div>;

  const data = q.data;
  const rates = data?.rates ?? [];
  const cheapest = rates[0];
  const needsSize = !!data?.needsSize;
  const showFields = editing || needsSize;
  const shown: Dims = editing || typed ? draft : { weightOz: text(data?.parcel.weightOz), lengthIn: text(data?.parcel.lengthIn), widthIn: text(data?.parcel.widthIn), heightIn: text(data?.parcel.heightIn) };
  const complete = (["weightOz", "lengthIn", "widthIn", "heightIn"] as const).every((k) => Number(shown[k]) > 0);
  const change = (k: keyof Dims, v: string) => { setDraft({ ...shown, [k]: v }); setEditing(true); };
  const field = (k: keyof Dims, name: string) => <Input aria-label={name} placeholder={name} inputMode="decimal" value={shown[k]} onChange={(e) => change(k, e.target.value)} className="w-24" />;
  const size = data && !needsSize ? `${data.packageLabel && !typed ? `${data.packageLabel} · ` : ""}${text(data.parcel.weightOz)} oz · ${text(data.parcel.lengthIn)} × ${text(data.parcel.widthIn)} × ${text(data.parcel.heightIn)} in` : "";

  return <div className="space-y-2 rounded-md border p-3 text-sm" data-testid="trade-label-buyer">
    <p className="font-medium">Shipping for your package</p>
    {q.isFetching && <p role="status" className="text-muted-foreground">Getting the shipping price…</p>}
    {!q.isFetching && cheapest && <p data-testid="trade-shipping-price" className="text-base font-bold">From ${Number(cheapest.amount).toFixed(2)} <span className="text-xs font-normal text-muted-foreground">{cheapest.provider} {cheapest.service}</span></p>}
    {!q.isFetching && needsSize && <p data-testid="trade-shipping-needs-size">Enter your packed weight{data?.parcel.lengthIn ? "" : " and size"} to see the shipping price. This item has no typical weight, so we don't guess it.</p>}
    {!q.isFetching && size && <p className="text-xs text-muted-foreground">{size} <button type="button" className="underline" onClick={() => { setDraft(shown); setEditing(true); }}>Change size</button></p>}
    {showFields && <div className="flex flex-wrap gap-2">
      {field("weightOz", "Weight (oz)")}{field("lengthIn", "Length (in)")}{field("widthIn", "Width (in)")}{field("heightIn", "Height (in)")}
      <Button size="sm" disabled={q.isFetching || !complete} onClick={() => { setDraft(shown); setTyped(shown); setEditing(false); void qc.invalidateQueries({ queryKey: ["trade-label-quote", tradeId, shown] }); }}>Update price</Button>
    </div>}
    {!q.isFetching && rates.length > 0 && <ul className="space-y-1">{rates.slice(0, 6).map((r) => <li key={r.objectId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span className="min-w-0 truncate">{r.provider} {r.service}{r.days ? ` · ${r.days}d` : ""}</span>
      <Button size="sm" variant="outline" disabled={b.isPending} onClick={() => b.mutate(r.objectId)}>Buy ${Number(r.amount).toFixed(2)}</Button>
    </li>)}</ul>}
    <p className="text-xs text-muted-foreground">Your saved card is charged only when you buy a label.</p>
    {q.error && <div role="alert" className="space-y-1 text-destructive"><p>{q.error.message}</p><Button size="sm" variant="outline" onClick={() => void q.refetch()}>Try again</Button></div>}
    {b.error && <p role="alert" className="text-destructive">{b.error.message}</p>}
  </div>;
}
