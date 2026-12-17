/**
 * The complete price of a live-show offer, shown before the buyer's card is held or charged:
 * offer, shipping, sales tax, card processing and the total. The total is reported upward so the
 * server can refuse a hold for any amount the buyer did not see.
 */
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { previewOfferPrice } from "@/lib/createOffer.functions";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { useBuyerFeeLabel } from "@/hooks/useBuyerFeeLabel";
import { buyerFeeLineName } from "@/lib/buyerFeeLabel";

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export function OfferPriceLines({ queueItemId, amount, onTotal }: { queueItemId: string; amount: number | null; onTotal: (totalCents: number | null) => void }) {
  useTxLanguage();
  const feeLabel = useBuyerFeeLabel();
  const preview = useServerFn(previewOfferPrice);
  const [q, setQ] = useState<Awaited<ReturnType<typeof previewOfferPrice>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    onTotal(null);
    setQ(null);
    setError(null);
    if (!amount || amount <= 0) return;
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await preview({ data: { queueItemId, amount } });
        if (mine !== seq.current) return;
        setQ(r);
        onTotal(r.totalCents);
      } catch (e) {
        if (mine !== seq.current) return;
        setError(e instanceof Error ? e.message : tx("Could not work out the price"));
      }
    }, 350);
    return () => clearTimeout(t);
    // onTotal and preview are stable enough for this purpose; re-running on them would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueItemId, amount]);

  if (!amount || amount <= 0) return null;
  if (error) return <p className="text-xs text-destructive" role="alert">{memberErrorText(error, "Could not work out the price")}</p>;
  if (!q) return <p className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> {tx("Working out the complete price…")}</p>;
  const row = (label: string, cents: number) => (
    <div className="flex justify-between"><span className="text-muted-foreground">{label}</span><span>{usd(cents)}</span></div>
  );
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1" data-testid="offer-price-lines">
      {row(tx("Your offer"), q.itemCents)}
      {row(tx("Shipping"), q.shippingCents)}
      {row(tx("Sales tax"), q.taxCents)}
      {q.otherFeesCents > 0 ? row(tx("International fee"), q.otherFeesCents) : null}
      {row(tx(buyerFeeLineName(feeLabel, false)), q.processingCents)}
      <div className="flex justify-between border-t border-border pt-1 text-sm font-bold">
        <span>{tx("Total if accepted")}</span><span data-testid="offer-total">{usd(q.totalCents)}</span>
      </div>
      <p className="text-[11px] text-muted-foreground">{tx("This is the most your card can be charged for this offer. A different price always needs your approval again.")}</p>
    </div>
  );
}
