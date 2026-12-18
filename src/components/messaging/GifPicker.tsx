import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { searchGifsFn } from "@/lib/gifs.functions";
import { GIF_QUERY_MAX, gifIdFromMessage, gifMoving, gifStill, type GifResult } from "@/lib/gifs";
import { tx } from "@/lib/phase2Text";

/** GIF search from GIPHY; choosing one sends it straight away as its own message. */
export function GifPicker({ onSend, disabled = false }: { onSend: (gifId: string) => void; disabled?: boolean }) {
  const search = useServerFn(searchGifsFn);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ status: "loading" | "ok" | "unavailable" | "error"; items: GifResult[] }>({ status: "loading", items: [] });
  const run = useRef(0);
  useEffect(() => {
    if (!open) return;
    const mine = ++run.current;
    setState((s) => ({ status: "loading", items: s.items }));
    const t = setTimeout(() => {
      search({ data: { query } }).then((r) => { if (mine === run.current) setState(r.status === "ok" ? { status: "ok", items: r.items } : { status: r.status, items: [] }); })
        .catch(() => { if (mine === run.current) setState({ status: "error", items: [] }); });
    }, query ? 350 : 0);
    return () => clearTimeout(t);
  }, [open, query, search]);
  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 text-xs font-black tracking-tight" aria-label={tx("Send a GIF")} title={tx("Send a GIF")} disabled={disabled}>GIF</Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="z-[300] w-[19rem] max-w-[calc(100vw-1.5rem)] p-2">
        <input type="search" value={query} maxLength={GIF_QUERY_MAX} onChange={(e) => setQuery(e.target.value)} aria-label={tx("Search GIFs")} placeholder={tx("Search GIFs")}
          className="w-full min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
        <div className="mt-2 max-h-64 min-h-24 overflow-y-auto" aria-live="polite" aria-busy={state.status === "loading"}>
          {state.status === "unavailable" && <p className="p-3 text-center text-xs text-muted-foreground">{tx("GIFs are not switched on yet.")}</p>}
          {state.status === "error" && <p role="alert" className="p-3 text-center text-xs text-destructive">{tx("GIFs could not be loaded. Please try again.")}</p>}
          {state.status === "ok" && state.items.length === 0 && <p className="p-3 text-center text-xs text-muted-foreground">{tx("No GIFs found. Try another word.")}</p>}
          {state.status === "loading" && state.items.length === 0 && <div className="grid grid-cols-3 gap-1">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-16 animate-pulse rounded-md bg-muted" />)}</div>}
          {state.items.length > 0 && (
            <div role="group" aria-label={tx("GIFs")} className="grid grid-cols-3 gap-1" data-testid="gif-results">
              {state.items.map((g) => (
                <button key={g.id} type="button" aria-label={tx("Send GIF: {{label}}", { label: g.title || "GIF" })} onClick={() => { setOpen(false); setQuery(""); onSend(g.id); }}
                  className="overflow-hidden rounded-md bg-muted focus-visible:ring-2 focus-visible:ring-ring"><img src={g.preview} alt="" loading="lazy" className="h-16 w-full object-cover" /></button>
              ))}
            </div>
          )}
        </div>
        <p className="mt-1.5 text-right text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Powered by GIPHY</p>
      </PopoverContent>
    </Popover>
  );
}

/** One GIF in a conversation. Members who ask for reduced motion see a still frame and choose to play it. */
export function GifMessage({ content, compact = false }: { content: string; /** Small in busy chats; a tap enlarges it. */ compact?: boolean }) {
  const id = gifIdFromMessage(content);
  const [play, setPlay] = useState(true);
  const [large, setLarge] = useState(false);
  useEffect(() => { if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setPlay(false); }, []);
  if (!id) return null;
  return (
    <span className="relative block w-fit overflow-hidden rounded-xl" data-testid="gif-message">
      <img src={play ? gifMoving(id) : gifStill(id)} alt="GIF" loading="lazy" className={`block max-w-full ${compact && !large ? "max-h-20 cursor-zoom-in" : compact ? "max-h-52 cursor-zoom-out" : "max-h-52"}`} {...(compact ? { onClick: () => setLarge((v) => !v), title: large ? tx("Make smaller") : tx("Enlarge") } : {})} />
      {!play && <button type="button" onClick={() => setPlay(true)} className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm font-bold text-white">{tx("Play GIF")}</button>}
      <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[9px] font-bold uppercase tracking-wide text-white">GIPHY</span>
    </span>
  );
}
