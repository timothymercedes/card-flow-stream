import { StorageImage } from '@/components/StorageMedia';
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HandCoins, X } from "lucide-react";
import { bulkSetVaultOffers } from "@/lib/vaultBulkOffers.functions";
import { MAX_BULK_ITEMS, matchesOfferFilter, type BulkCard, type OfferFilter } from "@/lib/vaultBulkOffers";

type Card = BulkCard & { name: string; image_url?: string | null };
const FILTERS: { key: OfferFilter; label: string }[] = [{ key: "all", label: "All items" }, { key: "accepting", label: "Accepting offers" }, { key: "not_accepting", label: "Not accepting offers" }];

/** Vault owner: choose many items and switch "Accepting offers" on or off together. */
export function VaultBulkOffers({ cards, lockedIds, onChanged }: { cards: Card[]; lockedIds: ReadonlySet<string>; onChanged: () => void }) {
  const save = useServerFn(bulkSetVaultOffers);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<OfferFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const shown = useMemo(() => cards.filter((c) => !c.is_sold && matchesOfferFilter(c, filter)), [cards, filter]);
  const accepting = cards.filter((c) => c.accept_offers === true).length;

  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  async function apply(accept: boolean) {
    if (!selected.size) return;
    if (selected.size > MAX_BULK_ITEMS) { toast.error(`Choose up to ${MAX_BULK_ITEMS} items at a time.`); return; }
    if (!accept && !window.confirm(`Stop accepting offers on ${selected.size} item${selected.size === 1 ? "" : "s"}? Offers still waiting on them will be closed and those buyers told. The items, their hearts and who can see them stay the same.`)) return;
    setBusy(true);
    try {
      const r = await save({ data: { cardIds: [...selected], accept } });
      if (r.ok) { toast.success(r.message); setSelected(new Set()); } else toast.error(r.message);
    } catch { toast.error("The change could not be saved. Please try again."); }
    finally { setBusy(false); onChanged(); }
  }

  if (!open) return (
    <button type="button" data-testid="vault-bulk-open" onClick={() => setOpen(true)} className="mb-3 grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-card p-3 text-left ring-1 ring-border/60 hover:bg-muted/40">
      <HandCoins className="h-4 w-4 text-primary" />
      <span className="min-w-0"><span className="block truncate text-sm font-bold">Manage offers for many items</span><span className="block truncate text-[11px] text-muted-foreground">{accepting} of {cards.length} item{cards.length === 1 ? "" : "s"} accepting offers</span></span>
      <span className="text-xs font-bold text-primary">Open</span>
    </button>
  );

  return (
    <section aria-label="Manage offers for many items" data-testid="vault-bulk" className="pb-panel mb-3 p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <h2 className="truncate text-sm font-bold">Manage offers for many items</h2>
        <button type="button" onClick={() => { setOpen(false); setSelected(new Set()); }} aria-label="Close bulk offer management" className="rounded-full bg-muted p-2"><X className="h-4 w-4" /></button>
      </div>
      <div role="group" aria-label="Offer filters" className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
        {FILTERS.map((f) => <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={`pb-chip shrink-0 ${filter === f.key ? "bg-primary text-primary-foreground" : ""}`}>{f.label}</button>)}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span data-testid="vault-bulk-count" className="font-bold tabular-nums">{selected.size} selected</span>
        <button type="button" onClick={() => setSelected(new Set(shown.slice(0, MAX_BULK_ITEMS).map((c) => c.id)))} className="rounded-lg border border-border px-2.5 py-1.5 font-bold">Select all</button>
        <button type="button" onClick={() => setSelected(new Set())} disabled={!selected.size} className="rounded-lg border border-border px-2.5 py-1.5 font-bold disabled:opacity-50">Clear selection</button>
      </div>
      {shown.length === 0 ? <p className="mt-3 rounded-lg bg-muted/40 p-4 text-center text-xs text-muted-foreground">No items match this filter.</p> : (
        <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto pr-1">
          {shown.map((c) => {
            const locked = lockedIds.has(c.id);
            return (
              <li key={c.id}>
                <label className={`grid cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg p-2 ${selected.has(c.id) ? "bg-primary/10 ring-1 ring-primary/50" : "bg-muted/40"}`}>
                  <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} />
                  {c.image_url ? <StorageImage src={c.image_url} alt="" loading="lazy" className="h-10 w-8 rounded object-cover" /> : <span className="h-10 w-8 rounded bg-muted" />}
                  <span className="min-w-0"><span className="block truncate text-xs font-semibold">{c.name}</span>{locked && <span className="block text-[10px] text-muted-foreground">Locked in a trade</span>}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${c.accept_offers ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>{c.accept_offers ? "Accepting" : "Not accepting"}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" disabled={!selected.size || busy} onClick={() => apply(true)} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">Mark selected as Accepting Offers</button>
        <button type="button" disabled={!selected.size || busy} onClick={() => apply(false)} className="min-h-10 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50">Mark selected as Not Accepting Offers</button>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Offers and who can see an item are separate settings. Changing offers here never changes an item's privacy.</p>
    </section>
  );
}
