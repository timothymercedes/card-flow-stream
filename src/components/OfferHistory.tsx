import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Loader2 } from "lucide-react";
import { getOfferHistory } from "@/lib/listingCounter.functions";
import { historyLabel, type HistoryEntry } from "@/lib/listingCounter";
import { tx } from "@/lib/phase2Text";

const money = (c: number | null) => (c == null ? "" : `$${(c / 100).toFixed(2)}`);
const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The step-by-step record of one offer, loaded only when opened. Shown to the buyer and seller of that offer. */
export function OfferHistory({ offerId, viewer, kind = "listing", outcome, defaultOpen = false }: { /** Open from the start, for a negotiation still in progress. */ defaultOpen?: boolean; offerId: string; viewer: "buyer" | "seller"; kind?: "listing" | "vault"; outcome?: string | null }) {
  const load = useServerFn(getOfferHistory);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ available: boolean; entries: HistoryEntry[] } | "loading" | "failed" | null>(null);

  async function toggle() {
    const next = !open; setOpen(next);
    if (!next) return;
    setState("loading");
    try { setState(await load({ data: { offerId, kind } })); } catch { setState("failed"); }
  }
  useEffect(() => { if (defaultOpen) { setOpen(true); setState("loading"); load({ data: { offerId, kind } }).then(setState, () => setState("failed")); } }, [defaultOpen, offerId, kind, outcome, load]);
  const who = (role: string) => (role === "system" ? tx("PullBid Live") : role === viewer ? tx("You") : role === "buyer" ? tx("Buyer") : kind === "vault" ? tx("Owner") : tx("Seller"));

  return (
    <div className="mt-2">
      <button type="button" onClick={() => void toggle()} aria-expanded={open} className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />{tx("Offer history")}
      </button>
      {open && (
        state === "loading" || state === null ? <p className="flex items-center gap-1 py-1 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />{tx("Loading…")}</p>
        : state === "failed" ? <p role="alert" className="py-1 text-xs text-destructive">{tx("The history could not be loaded. Please try again.")}</p>
        : !state.available ? <p className="py-1 text-xs text-muted-foreground">{tx("Step-by-step history is not switched on yet.")}</p>
        : state.entries.length === 0 ? <p className="py-1 text-xs text-muted-foreground">{tx("No steps recorded for this offer.")}</p>
        : (
          <ol data-testid="offer-history" className="mt-1 space-y-1 border-l border-border pl-3 text-xs">
            {state.entries.map((h) => (
              <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <span className="min-w-0"><span className="font-semibold">{tx(historyLabel(h.event, outcome))}</span>{h.amountCents != null ? <> · {money(h.amountCents)}</> : null}{h.previousCents != null ? <span className="text-muted-foreground"> (was {money(h.previousCents)})</span> : null}<span className="text-muted-foreground"> · {who(h.byRole)}</span></span>
                <time className="shrink-0 text-muted-foreground" dateTime={h.at}>{when(h.at)}</time>
              </li>
            ))}
          </ol>
        )
      )}
    </div>
  );
}
