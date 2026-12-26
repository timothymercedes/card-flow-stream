import { badgeText, type Count } from "@/lib/memberAttention";
import { tx } from "@/lib/phase2Text";

/**
 * The one numerical badge used on every menu, tab, sidebar and card, for members and staff alike. It disappears at
 * zero, shows a dash when the count could not be read (never a false zero) and 99+ above 99.
 */
export function CountBadge({ count, atLeast = false, label, className = "", testId }: { count: Count; /** More may be waiting in a part that could not be read: shown as "3+". */ atLeast?: boolean; /** Read aloud instead of the bare number, for example "3 paid orders to send". */ label?: string; className?: string; testId?: string }) {
  const text = badgeText(count, atLeast);
  if (text === null) return null;
  const unknown = count === null;
  return <span role="img" data-count-badge={unknown ? "unknown" : "known"} {...(testId ? { "data-testid": testId } : {})}
    aria-label={unknown ? tx("Count unavailable") : label ?? tx("{{count}} waiting", { count: count as number })} title={unknown ? tx("Count unavailable") : undefined}
    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums ${unknown ? "bg-muted text-muted-foreground ring-1 ring-border" : "bg-live text-live-foreground"} ${className}`}>{text}</span>;
}
