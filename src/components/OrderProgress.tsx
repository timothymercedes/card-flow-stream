import { Check } from "lucide-react";
import { orderProgress, type OrderListRow } from "@/lib/orderList";
import { tx } from "@/lib/phase2Text";

/** The order's stages from confirmed payment to delivery, the same for buyer and seller. Shows nothing for a cancelled or refunded order. */
export function OrderProgress({ order, pickup = false }: { order: OrderListRow; pickup?: boolean }) {
  const steps = orderProgress(order, pickup);
  if (steps.length === 0) return null;
  return (
    <ol data-testid="order-progress" className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={tx("Order progress")}>
      {steps.map((s, i) => (
        <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} className="min-w-0">
          <div className="flex items-center">
            <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${s.state === "done" ? "bg-primary text-primary-foreground" : s.state === "current" ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400" : "bg-muted text-muted-foreground"}`}>
              {s.state === "done" ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            {i < steps.length - 1 && <span className={`mx-1 h-0.5 min-w-0 flex-1 rounded ${s.state === "done" ? "bg-primary" : "bg-muted"}`} />}
          </div>
          <p className={`mt-1 truncate text-[10px] leading-tight ${s.state === "todo" ? "text-muted-foreground" : "font-semibold"}`}>{tx(s.label)}</p>
          {s.at && <p className="truncate text-[9px] text-muted-foreground">{new Date(s.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>}
        </li>
      ))}
    </ol>
  );
}
