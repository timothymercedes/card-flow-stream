import { Check } from "lucide-react";
import { orderProgress, type OrderListRow } from "@/lib/orderList";
import { tx } from "@/lib/phase2Text";

/** The order's stages from payment to completion, the same for buyer and seller. Shows nothing for a cancelled or refunded order. */
export function OrderProgress({ order, pickup = false }: { order: OrderListRow; pickup?: boolean }) {
  const steps = orderProgress(order, pickup);
  if (steps.length === 0) return null;
  const at = steps.findIndex((s) => s.state === "current");
  const shown = steps[at === -1 ? steps.length - 1 : at];
  return (
    <div data-testid="order-progress" className="mt-2">
      <ol className="flex items-center" aria-label={tx("Order progress")}>
        {steps.map((s, i) => (
          <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} aria-label={tx(s.label)} title={tx(s.label)} className={`flex items-center ${i < steps.length - 1 ? "min-w-0 flex-1" : ""}`}>
            <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${s.state === "done" ? "bg-primary text-primary-foreground" : s.state === "current" ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400" : "bg-muted text-muted-foreground"}`}>
              {s.state === "done" ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            {i < steps.length - 1 && <span className={`mx-1 h-0.5 min-w-0 flex-1 rounded ${s.state === "done" ? "bg-primary" : "bg-muted"}`} />}
          </li>
        ))}
      </ol>
      {shown && (
        <p data-testid="order-progress-now" className="mt-1 text-[11px] leading-tight">
          <span className="font-semibold">{at === -1 ? tx(shown.label) : `${at + 1}/${steps.length} · ${tx(shown.label)}`}</span>
          {at > 0 && steps[at - 1]?.at ? <span className="text-muted-foreground"> · {tx(steps[at - 1]!.label)} {new Date(steps[at - 1]!.at as string).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span> : null}
        </p>
      )}
    </div>
  );
}
