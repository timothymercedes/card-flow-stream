import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyPanel } from "@/components/PageKit";
import { supabase } from "@/integrations/supabase/client";
import { exploreNearbyFn } from "@/lib/pickupSelling.functions";

type Card = { id: string; title: string; imageUrl: string | null; price: number | null; areaLabel: string; distanceMiles: number; mode: "pickup" | "both" };
const RADII = [5, 10, 25, 50, 100] as const;

/** Items offered for pickup near the shopper. Uses the device's location only when asked; loads more as the shopper scrolls. */
export function ExploreNearby() {
  const explore = useServerFn(exploreNearbyFn);
  const [here, setHere] = useState<{ latitude: number; longitude: number } | null>(null);
  const [radius, setRadius] = useState<number>(25);
  const [cards, setCards] = useState<Card[]>([]);
  const [state, setState] = useState<"idle" | "locating" | "loading" | "ready" | "closed" | "error" | "denied">("idle");
  const [more, setMore] = useState(false);
  const request = useRef(0), offset = useRef(0), sentinel = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async (at: { latitude: number; longitude: number }, miles: number, from: number) => {
    const mine = ++request.current;
    if (from === 0) setState("loading");
    try {
      const r = await explore({ data: { latitude: at.latitude, longitude: at.longitude, radiusMiles: miles, offset: from } });
      if (mine !== request.current) return;
      if (!r.open) { setCards([]); setMore(false); setState("closed"); return; }
      const ids = r.items.map((i) => i.listingId);
      const rows = ids.length ? (await supabase.from("listings").select("id,title,image_url,price,buy_now_price").in("id", ids)).data ?? [] : [];
      if (mine !== request.current) return;
      const byId = new Map(rows.map((x) => [String(x.id), x]));
      const next = r.items.flatMap((i): Card[] => { const l = byId.get(i.listingId); return l ? [{ id: i.listingId, title: l.title || "Listing", imageUrl: l.image_url ?? null, price: l.buy_now_price ?? l.price ?? null, areaLabel: i.areaLabel, distanceMiles: i.distanceMiles, mode: i.mode }] : []; });
      offset.current = from + r.items.length;
      setCards((prev) => (from === 0 ? next : [...prev, ...next]));
      setMore(r.items.length === 24);
      setState("ready");
    } catch { if (mine === request.current) setState("error"); }
  }, [explore]);

  function locate() {
    if (!navigator.geolocation) { setState("denied"); return; }
    setState("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => { const at = { latitude: p.coords.latitude, longitude: p.coords.longitude }; setHere(at); void load(at, radius, 0); },
      () => setState("denied"), { timeout: 15000 });
  }
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || !here) return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) { setMore(false); void load(here, radius, offset.current); } }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, here, radius, load]);

  if (!here) return (
    <EmptyPanel compact icon={MapPin} title={state === "denied" ? "Location wasn't shared" : state === "locating" ? "Finding where you are…" : "See items you can pick up near you"}
      actions={<Button size="sm" disabled={state === "locating"} onClick={locate}>Use my location</Button>}>
      {state === "denied" ? "Allow location for this site to see nearby pickups. Searching by city or ZIP code isn't available yet." : "Your location is used for this search only and is not saved. Sellers' addresses are never shown here."}
    </EmptyPanel>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">Within</span>
        {RADII.map((r) => <button key={r} type="button" aria-pressed={radius === r} onClick={() => { setRadius(r); void load(here, r, 0); }} className={`pb-chip text-xs font-bold ${radius === r ? "bg-primary text-primary-foreground" : ""}`}>{r} mi</button>)}
      </div>
      {state === "loading" ? <EmptyPanel compact role="status" title="Looking for pickups near you…" tone="primary" />
        : state === "error" ? <EmptyPanel compact title="Couldn't load nearby pickups" tone="error" actions={<Button size="sm" onClick={() => load(here, radius, 0)}>Try again</Button>} />
        : state === "closed" ? <EmptyPanel compact icon={MapPin} title="No pickup listings yet">Local Pickup isn't open for new orders yet. Items available for pickup near you will appear here.</EmptyPanel>
        : !cards.length ? <EmptyPanel compact icon={MapPin} title={`Nothing to pick up within ${radius} miles`}>Try a wider distance.</EmptyPanel>
        : <div className="pb-product-grid">{cards.map((c) => (
          <div key={c.id} className="pb-card min-w-0 overflow-hidden"><Link to="/market/$id" params={{ id: c.id }} className="block">
            <div className="aspect-square bg-muted">{c.imageUrl && <img src={c.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}</div>
            <div className="space-y-0.5 p-2">
              <p className="truncate text-xs font-bold">{c.title}</p>
              <p className="text-xs">{c.price == null ? "—" : `$${Number(c.price).toFixed(2)}`}</p>
              <p className="truncate text-[11px] text-muted-foreground"><MapPin className="mr-0.5 inline h-3 w-3" />{c.areaLabel} · about {c.distanceMiles} mi{c.mode === "both" ? " · ships too" : ""}</p>
            </div>
          </Link><Link to="/pickup/checkout/$listingId" params={{ listingId: c.id }} className="block border-t border-border p-2 text-center text-xs font-bold text-gold">Buy for pickup</Link></div>))}</div>}
      <div ref={sentinel} aria-hidden="true" />
    </div>
  );
}
