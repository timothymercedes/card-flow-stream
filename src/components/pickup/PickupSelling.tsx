import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyPanel, Panel } from "@/components/PageKit";
import { supabase } from "@/integrations/supabase/client";
import { useRun, useServerLoad } from "./PickupKit";
import { PickupPlaceForm } from "./PickupPlaceForm";
import { archivePickupPlaceFn, getListingPickupFn, getPickupPlacesFn, setListingPickupFn } from "@/lib/pickupSelling.functions";

type Mode = "shipping" | "pickup" | "both";
const MODE_LABEL: Record<Mode, string> = { shipping: "Shipping only", pickup: "Local pickup only", both: "Shipping or local pickup" };

/** Seller's private pickup places and how each of their listings can be received. Addresses are shown to this seller only. */
export function PickupSelling({ userId }: { userId: string }) {
  const readPlaces = useServerFn(getPickupPlacesFn), archive = useServerFn(archivePickupPlaceFn);
  const setMode = useServerFn(setListingPickupFn), readModes = useServerFn(getListingPickupFn);
  const { data, failed, reload } = useServerLoad(() => readPlaces(), true);
  const [listings, setListings] = useState<{ id: string; title: string }[] | null>(null);
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [tick, setTick] = useState(0);
  const { busy, run } = useRun(() => { reload(); setTick((t) => t + 1); });

  useEffect(() => {
    let live = true;
    (async () => {
      const { data: rows, error } = await supabase.from("listings").select("id,title").eq("seller_id", userId).eq("is_demo", false).order("created_at", { ascending: false }).limit(100);
      if (!live) return;
      if (error) { setListings([]); return; }
      const mine = (rows ?? []).map((r) => ({ id: String(r.id), title: r.title || "Listing" }));
      setListings(mine);
      if (mine.length) { try { const m = await readModes({ data: { listingIds: mine.map((l) => l.id) } }); if (live) setModes(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.mode]))); } catch { /* shown as shipping only */ } }
    })();
    return () => { live = false; };
  }, [userId, tick, readModes]);

  if (!data) return <EmptyPanel compact role="status" title={failed ? "Couldn't load your pickup places" : "Loading your pickup places…"} tone={failed ? "error" : "primary"} />;
  if (!data.installed) return <EmptyPanel compact icon={MapPin} title="Selling with Local Pickup isn't open yet">You'll be able to save a private pickup place here and choose which listings can be collected in person.</EmptyPanel>;
  const places = data.places;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="My pickup places">
        <p className="mb-2 text-xs text-muted-foreground">Shoppers only ever see the public area. The address is shown to a buyer 10 minutes before a confirmed appointment, after both live checks.</p>
        {places.length ? <ul className="mb-3 space-y-2">{places.map((p) => (
          <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border p-2 text-xs">
            <span className="min-w-0"><span className="block truncate font-semibold">{p.label || p.areaLabel}</span><span className="block truncate text-muted-foreground">{p.address}, {p.city} {p.state} {p.postalCode} · shown as "{p.areaLabel}"</span></span>
            <Button size="sm" variant="outline" disabled={busy} aria-label={`Remove ${p.label || p.areaLabel}`} onClick={() => run(() => archive({ data: { id: p.id } }), "Pickup place removed.")}><Trash2 className="h-3.5 w-3.5" /></Button>
          </li>))}</ul> : <p className="mb-3 text-xs text-muted-foreground">No pickup place saved yet.</p>}
        <PickupPlaceForm onSaved={() => { reload(); setTick((t) => t + 1); }} />
      </Panel>
      <Panel title="How my listings can be received">
        {!listings ? <p className="py-3 text-center text-xs text-muted-foreground" role="status">Loading your listings…</p>
          : !listings.length ? <p className="py-3 text-center text-xs text-muted-foreground">You have no listings yet.</p>
          : <ul className="space-y-2">{listings.map((l) => {
            const mode = modes[l.id] ?? "shipping";
            return (
              <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
                <span className="min-w-0 truncate font-semibold">{l.title}</span>
                <select aria-label={`How "${l.title}" can be received`} className="rounded-md border border-border bg-background px-2 py-1 text-xs" value={mode} disabled={busy || (!places.length && mode === "shipping")}
                  onChange={(e) => { const next = e.target.value as Mode; void run(() => setMode({ data: { listingId: l.id, mode: next, placeId: next === "shipping" ? null : places[0]?.id ?? null } }), "Listing updated."); }}>
                  {(Object.keys(MODE_LABEL) as Mode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                </select>
              </li>);
          })}</ul>}
        {!places.length && <p className="mt-2 text-xs text-muted-foreground">Save a pickup place first to offer pickup on a listing.</p>}
      </Panel>
    </div>
  );
}
