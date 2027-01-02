import { Check } from "lucide-react";
import { sellerShippingStages, type ShippingStageFacts } from "@/lib/shippingStages";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/** The seller's six shipping stages for one order. Display only; shows nothing when there is nothing to ship. */
export function ShippingStages({ order, preparing = false, postagePrinted = false, labelOpened = false }: { order: ShippingStageFacts; preparing?: boolean; postagePrinted?: boolean; labelOpened?: boolean }) {
  useTxLanguage();
  const steps = sellerShippingStages(order, { preparing, postagePrinted, labelOpened });
  if (steps.length === 0) return null;
  const at = steps.findIndex((s) => s.state === "current");
  return (
    <div data-testid="shipping-stages" className="mt-2 rounded-lg border border-border bg-muted/30 p-2">
      <ol aria-label={tx("Shipping steps")} className="grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.key} data-state={s.state} aria-current={s.state === "current" ? "step" : undefined} className="flex min-w-0 items-center gap-1.5">
            <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${s.state === "done" ? "bg-primary text-primary-foreground" : s.state === "current" ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400" : "bg-muted text-muted-foreground"}`}>
              {s.state === "done" ? <Check className="h-3 w-3" /> : s.state === "unrecorded" || s.state === "not_applicable" ? "–" : i + 1}
            </span>
            <span className={`min-w-0 text-[10px] leading-tight ${s.state === "current" ? "font-bold text-foreground" : s.state === "done" ? "text-foreground" : "text-muted-foreground"}`}>{tx(s.label)}{s.state === "unrecorded" ? <span className="block text-[9px] font-normal">{tx("Not recorded")}</span> : s.note ? <span className="block text-[9px] font-normal text-muted-foreground">{tx(s.note)}</span> : null}</span>
          </li>
        ))}
      </ol>
      {at >= 0 && <p data-testid="shipping-stage-now" className="mt-1.5 text-[11px] font-semibold">{tx("Step {{n}} of 6: {{step}}", { n: at + 1, step: tx(steps[at]!.label) })}</p>}
    </div>
  );
}
