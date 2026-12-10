import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Loads the next page by itself as the reader nears the end of a list, so no page needs a "Load more" button.
 * It asks once per page: never while a request is running, never after the last page, and after a failed
 * request it waits for the reader to press Retry instead of asking again and again.
 */
export function AutoLoadMore({ hasMore, loading, onLoad, label = "Loading more…", className = "" }: {
  hasMore: boolean; loading: boolean; onLoad: () => unknown; label?: string; className?: string;
}) {
  const marker = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(onLoad); run.current = onLoad;
  const busy = useRef(false);
  const ask = async () => {
    if (busy.current) return;
    busy.current = true; setFailed(false);
    try {
      const result = await run.current() as { isError?: boolean } | undefined;
      if (result && typeof result === "object" && result.isError) setFailed(true);
    } catch { setFailed(true); } finally { busy.current = false; }
  };
  useEffect(() => {
    const el = marker.current;
    if (!el || !hasMore || loading || failed) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) void ask(); }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loading, failed]);
  if (!hasMore) return null;
  return (
    <div ref={marker} data-testid="auto-load-more" className={`flex min-h-11 items-center justify-center gap-2 py-3 text-xs text-muted-foreground ${className}`}>
      {failed
        ? <span role="alert">More could not load. <button type="button" onClick={() => void ask()} className="min-h-11 px-2 font-bold text-primary">Retry</button></span>
        : <span role="status" className="inline-flex items-center gap-2"><Loader2 className={`h-4 w-4 ${loading ? "animate-spin" : "opacity-0"}`} aria-hidden="true" />{loading ? label : ""}</span>}
    </div>
  );
}
