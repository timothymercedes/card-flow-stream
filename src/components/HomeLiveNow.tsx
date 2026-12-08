import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Gavel, Package, Radio, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SellerBadge } from "@/components/SellerBadge";
import { HomeNote, HOME_CARD_GRID } from "@/components/HomeSection";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { PUBLIC_LIVE_STREAM_COLUMNS } from "@/lib/liveStreamAccess";
import { useRealtimeChannel } from "@/lib/realtime";
import { useShuffleBucket, shuffleBy } from "@/lib/shuffle";

type Stream = { id: string; title: string; thumbnail_url: string | null; seller_id: string; stream_type: string | null; current_bid: number | null; category: string | null };

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-linear-to-br from-primary/20 via-card to-accent p-3 text-center">
      <Package className="h-7 w-7 text-primary/70" />
      <span className="line-clamp-2 text-[10px] font-semibold text-muted-foreground">{alt}</span>
    </div>
  );
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />;
}

/** Homepage Live Now: public Live Auctions and Flex Live sessions streaming right now, the member's interests first. */
export function HomeLiveNow({ interests, limit = 6, onEmpty }: { interests: string[]; limit?: number; onEmpty?: (empty: boolean) => void }) {
  const [all, setAll] = useState<Stream[]>([]);
  const [state, setState] = useState<"pending" | "ready" | "error">("pending");
  const [tick, setTick] = useState(0);
  const bucket = useShuffleBucket();
  const interestKey = interests.join(",");
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as "*")
        .eq("status", "live").eq("is_demo", false).eq("is_private", false)
        .order("promotion_score", { ascending: false }).order("created_at", { ascending: false }).limit(40);
      if (cancelled) return;
      setAll(error ? [] : ((data ?? []) as unknown as Stream[]));
      setState(error ? "error" : "ready");
    })();
    return () => { cancelled = true; };
  }, [tick]);
  useRealtimeChannel({ name: "home-live-now" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "live_streams" } as never, () => setTick((n) => n + 1)));

  const streams = useMemo(() => {
    const wanted = interestKey ? interestKey.split(",") : [];
    const shuffled = shuffleBy(all, bucket);
    return [...shuffled].sort((a, b) => Number(wanted.includes(b.category ?? "")) - Number(wanted.includes(a.category ?? ""))).slice(0, limit);
  }, [all, bucket, interestKey, limit]);
  const ids = streams.map((s) => s.id).join(",");
  const viewers = useQuery({ queryKey: ["home-live-viewers", ids], enabled: streams.length > 0, refetchInterval: 30_000, queryFn: async () => {
    const result = await supabase.rpc("live_stream_viewer_counts", { _stream_ids: ids.split(",") });
    if (result.error) throw new Error("Viewer counts unavailable.");
    return new Map((result.data ?? []).map((row) => [row.stream_id, row.viewers]));
  } });
  const none = state === "ready" && streams.length === 0;
  useEffect(() => { if (state === "ready") onEmpty?.(none); }, [state, none, onEmpty]);

  if (state === "pending") return <HomeNote role="status">Loading live shows…</HomeNote>;
  if (state === "error") return <HomeNote role="alert">Live shows are unavailable. <Button variant="link" onClick={() => setTick((n) => n + 1)}>Retry</Button></HomeNote>;
  const [featured, ...rest] = streams;
  if (!featured) return <HomeNote icon={Radio}>{HOME_EMPTY_TEXT.live}</HomeNote>;
  const watching = (id: string, word: string) => (viewers.data?.has(id) ? `${viewers.data.get(id)} ${word}` : "Viewer count unavailable");
  return (
    <div data-testid="home-live-now">
      <Link to="/live/$id" params={{ id: featured.id }} aria-label={`Featured live show: ${featured.title}`} className="pb-hero group mb-4 grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center sm:p-4">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-muted ring-1 ring-highlight/50">
          <Thumb src={featured.thumbnail_url} alt={featured.title} />
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-live px-2 py-1 text-xs font-bold text-live-foreground"><span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" />{featured.stream_type === "show_off" ? "FLEX LIVE" : "LIVE"}</span>
        </div>
        <div className="min-w-0 space-y-2">
          <p className="line-clamp-2 text-xl font-black leading-tight sm:text-2xl">{featured.title}</p>
          <SellerBadge sellerId={featured.seller_id} linkable={false} />
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5 font-bold text-primary"><Users className="h-4 w-4" />{watching(featured.id, "watching")}</span>
            {Number(featured.current_bid) > 0 && <span className="inline-flex items-center gap-1.5"><Gavel className="h-4 w-4" />Current bid ${Number(featured.current_bid).toFixed(0)}</span>}
          </p>
          <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground shadow-[var(--shadow-primary)]">Watch Live Now <ChevronRight className="h-4 w-4" /></span>
        </div>
      </Link>
      {rest.length > 0 && (
        <div className={HOME_CARD_GRID}>
          {rest.map((s) => (
            <Link key={s.id} to="/live/$id" params={{ id: s.id }} className="group min-w-0">
              <div className="home-card relative aspect-[3/4] overflow-hidden bg-muted">
                <Thumb src={s.thumbnail_url} alt={s.title} />
                <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-live px-2 py-0.5 text-[10px] font-bold text-live-foreground">
                  <span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" /> {s.stream_type === "show_off" ? "FLEX" : "LIVE"}
                </div>
                <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-background/95 to-transparent p-2.5">
                  <p className="line-clamp-1 text-sm font-bold">{s.title}</p>
                  {Number(s.current_bid) > 0 && <p className="text-xs font-semibold text-primary">${Number(s.current_bid).toFixed(0)}</p>}
                </div>
              </div>
              <div className="mt-2"><SellerBadge sellerId={s.seller_id} linkable={false} /></div>
              <p className="mt-1 text-xs text-muted-foreground">{watching(s.id, "viewers")}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
