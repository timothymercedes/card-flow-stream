import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { labelsReadyToPrint, type LabelOrder } from "@/lib/shoppingHelpers";

/** Seller Hub: pick several purchased labels and open them together for printing. */
export function BatchLabelPrinter({ orders }: { orders: LabelOrder[] }) {
  useTxLanguage();
  const ready = useMemo(() => labelsReadyToPrint(orders), [orders]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [blocked, setBlocked] = useState(0);
  if (ready.length < 2) return null;
  const chosen = ready.filter((o) => picked[o.id] ?? true);

  function printChosen() {
    let failed = 0;
    for (const o of chosen) {
      // Asking for "noopener" makes window.open answer null even when the tab opens, so a blocked
      // pop-up could not be told apart. Open normally, then cut the link back to this page.
      const w = window.open(o.label_url ?? "", "_blank");
      if (!w) failed++;
      else w.opener = null;
    }
    setBlocked(failed);
  }

  return (
    <div className="rounded-xl bg-card p-3 ring-1 ring-border/60">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-sm font-bold">
        <span className="flex items-center gap-2"><Printer className="h-4 w-4 text-primary" /> {tx("Print labels together")}</span>
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary">{ready.length} {tx("ready")}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          {ready.map((o) => (
            <label key={o.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={picked[o.id] ?? true}
                onChange={(e) => setPicked((p) => ({ ...p, [o.id]: e.target.checked }))} />
              <span className="min-w-0 truncate"><span className="font-mono font-bold">{o.order_number ?? o.id.slice(0, 8)}</span> · {o.title ?? "Order"}</span>
            </label>
          ))}
          <button onClick={printChosen} disabled={chosen.length === 0}
            className="mt-1 w-full rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">
            {chosen.length === 1 ? tx("Open one label to print") : tx("Open {{count}} labels to print", { count: chosen.length })}
          </button>
          {blocked > 0 && (
            <p role="alert" className="text-[11px] text-destructive">
              {tx("Your browser blocked {{count}} labels. Allow pop-ups for this site, then try again.", { count: blocked })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
