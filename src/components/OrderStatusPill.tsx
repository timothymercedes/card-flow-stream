import { orderStatusLine } from "@/lib/orderStatusLine";
import { tx } from "@/lib/phase2Text";

const TONE = { ok: "bg-primary/15 text-primary", wait: "bg-amber-500/15 text-amber-400", bad: "bg-destructive/15 text-destructive", muted: "bg-muted text-muted-foreground" } as const;

/** The single status an order shows to its buyer or seller. */
export function OrderStatusPill({ order, viewer, pickup = false }: { order: { status?: string | null; payment_status?: string | null }; viewer: "buyer" | "seller"; pickup?: boolean }) {
  const line = orderStatusLine(order, viewer, pickup);
  return <span data-testid="order-status" className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${TONE[line.tone]}`}>{tx(line.label)}</span>;
}
