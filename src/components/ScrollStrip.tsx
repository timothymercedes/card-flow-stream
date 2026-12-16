import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { stripOverflow, stripStep } from "@/lib/scrollStrip";

export type ScrollStripItem = { key: string; label: string };

/**
 * One row of tabs or buttons that never hides an entry: arrows appear on the side that has more, the row scrolls with
 * a wheel, trackpad, finger or the keyboard, a thin scrollbar stays visible, and the selected entry is brought into view.
 * With `items`, a "More" menu lists every entry while the row overflows.
 */
export function ScrollStrip({ children, className, label, items, current, onPick }: {
  children: ReactNode; className?: string; label?: string;
  items?: readonly ScrollStripItem[]; current?: string; onPick?: (key: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = stripOverflow(el.scrollLeft, el.clientWidth, el.scrollWidth);
    setEdge((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, []);

  const showSelected = useCallback((smooth: boolean) => {
    const el = ref.current;
    const chosen = el?.querySelector<HTMLElement>('[aria-selected="true"],[data-state="active"],[aria-current="page"],[aria-current="true"],[aria-pressed="true"]');
    if (!el || !chosen) return;
    const box = el.getBoundingClientRect(), item = chosen.getBoundingClientRect();
    if (item.left >= box.left + 36 && item.right <= box.right - 36) return;
    el.scrollTo({ left: el.scrollLeft + (item.left - box.left) - (box.width - item.width) / 2, behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure(); showSelected(false);
    const resize = new ResizeObserver(() => { measure(); });
    resize.observe(el);
    for (const child of Array.from(el.children)) resize.observe(child);
    // A change of the selected entry (or of the entries themselves) re-measures and brings the selection into view.
    const watch = new MutationObserver(() => { measure(); showSelected(true); });
    watch.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "data-state", "aria-current", "aria-pressed"] });
    // A mouse wheel scrolls the row sideways; a trackpad's own sideways gesture is left alone.
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth + 1) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { resize.disconnect(); watch.disconnect(); el.removeEventListener("wheel", wheel); };
  }, [measure, showSelected]);

  const move = (direction: -1 | 1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: direction * stripStep(el.clientWidth), behavior: "smooth" });
  };
  const overflowing = edge.left || edge.right;
  const arrow = "pointer-events-auto grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className={cn("scroll-strip grid min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1", className)} data-overflowing={overflowing ? "true" : "false"} data-testid="scroll-strip">
      <div className="flex">{edge.left && <button type="button" className={arrow} aria-label={`Scroll ${label ?? "tabs"} left`} onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" aria-hidden /></button>}</div>
      <div ref={ref} onScroll={measure} tabIndex={overflowing ? 0 : -1} role="group" aria-label={label ? `${label} (scrolls sideways)` : "Scrolls sideways"}
        className="scroll-strip-track min-w-0 overflow-x-auto overscroll-x-contain scroll-smooth pb-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        {children}
      </div>
      <div className="flex items-center gap-1">
        {edge.right && <button type="button" className={arrow} aria-label={`Scroll ${label ?? "tabs"} right`} onClick={() => move(1)}><ChevronRight className="h-4 w-4" aria-hidden /></button>}
        {overflowing && items && onPick && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className={arrow} aria-label={`All ${label ?? "tabs"}`}><MoreHorizontal className="h-4 w-4" aria-hidden /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[70dvh] overflow-y-auto">
              {items.map((i) => <DropdownMenuItem key={i.key} onSelect={() => onPick(i.key)} className={cn("min-h-10", i.key === current && "font-bold text-primary")}>{i.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
