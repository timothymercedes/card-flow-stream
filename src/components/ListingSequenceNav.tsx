import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { extendSequence, nearbyIds, readListingSequence, rememberListingSequence, sequencePlace, stepTo, swipeDirection, type ListingSequence } from "@/lib/listingSequence";
import { listingBuyable } from "@/lib/listingAvailability";
import { readAvailability, searchMarketplace } from "@/lib/marketplaceSearch";
import { seededHash } from "@/lib/shuffle";

const PAGE = 40;
/** Typing, an open window, a photo strip or any sideways scroller keeps its own arrows and swipes. */
const BUSY = "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='slider'], [data-listing-swipe-skip], .overflow-x-auto";

/**
 * Previous / next listing in the Marketplace list the buyer came from, with the position ("12 of 85").
 * Arrows, the left and right keys and a sideways swipe all move the same way. Moving replaces the current page in history,
 * so Back still returns to the Marketplace at the place the buyer left it.
 */
export function ListingSequenceNav({ id }: { id: string }) {
  const navigate = useNavigate();
  const [seq, setSeq] = useState<ListingSequence | null>(null);
  useEffect(() => { setSeq(readListingSequence()); }, [id]);
  const place = sequencePlace(seq, id);
  const near = seq && place ? nearbyIds(seq, place.index) : [];
  const states = useQuery({ queryKey: ["listing-sequence-availability", near], enabled: near.length > 0, staleTime: 20_000,
    queryFn: async () => new Set((await readAvailability(near)).filter((l) => listingBuyable(l)).map((l) => l.id)) });
  const open = useCallback((other: string) => states.data?.has(other) === true, [states.data]);
  const prev = seq && place && states.data ? stepTo(seq, place.index, -1, open) : null;
  const next = seq && place && states.data ? stepTo(seq, place.index, 1, open) : null;

  // Near the end of one page of a longer search, the next page is added quietly so Next keeps going.
  const extending = useRef(false);
  useEffect(() => {
    if (!seq?.more || !place || place.index < seq.ids.length - 3 || extending.current) return;
    extending.current = true;
    const more = seq.more;
    void searchMarketplace(more.q, more.department, more.filters, more.page, PAGE).then((r) => {
      const found = r.items.map((l) => String(l["id"]));
      const ordered = more.seed === null ? found : [...found].sort((a, b) => seededHash(a, more.seed!) - seededHash(b, more.seed!));
      const grown = extendSequence(seq, ordered, PAGE);
      rememberListingSequence(grown); setSeq(grown);
    }).catch(() => { const ended = { ...seq, more: null }; rememberListingSequence(ended); setSeq(ended); }).finally(() => { extending.current = false; });
  }, [seq, place?.index]);

  const go = useCallback((target: string | null) => { if (target) void navigate({ to: "/market/$id", params: { id: target }, replace: true }); }, [navigate]);

  useEffect(() => {
    if (!place) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if ((e.target as Element | null)?.closest?.(BUSY) || document.querySelector("[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']")) return;
      const target = e.key === "ArrowLeft" ? prev : next;
      if (target) { e.preventDefault(); go(target); }
    };
    let start: { x: number; y: number; at: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && t && (window.visualViewport?.scale ?? 1) <= 1.01 && !(e.target as Element | null)?.closest?.(BUSY) ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
    };
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!start || !t || e.touches.length > 0) { start = null; return; }
      const direction = swipeDirection(t.clientX - start.x, t.clientY - start.y, Date.now() - start.at);
      start = null;
      if (direction) go(direction === 1 ? next : prev);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("touchstart", onStart); window.removeEventListener("touchend", onEnd); };
  }, [place?.index, prev, next, go]);

  if (!place) return null;
  const arrow = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-border bg-card px-3 text-sm font-bold text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-40";
  return (
    <nav aria-label="Browse listings" data-testid="listing-sequence" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-4 py-2">
      <button type="button" className={arrow} disabled={!prev} aria-label="Previous listing" onClick={() => go(prev)}><ChevronLeft className="h-5 w-5" aria-hidden /><span className="hidden sm:inline">Previous</span></button>
      <p className="truncate text-center text-sm font-semibold tabular-nums text-muted-foreground" aria-live="polite">{place.position.toLocaleString()} of {place.total.toLocaleString()}</p>
      <button type="button" className={arrow} disabled={!next} aria-label="Next listing" onClick={() => go(next)}><span className="hidden sm:inline">Next</span><ChevronRight className="h-5 w-5" aria-hidden /></button>
    </nav>
  );
}
