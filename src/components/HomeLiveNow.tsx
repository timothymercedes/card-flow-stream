import { LiveShowCover } from "@/components/LiveShowCover";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { rankLiveShows, showTier } from "@/lib/liveShowRanking";
import { PromoCountdown, useExpiryTick } from "@/components/PromoCountdown";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gavel, Radio, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SellerBadge } from "@/components/SellerBadge";
import { HomeNote, HOME_ROW_WIDE, RailEnd } from "@/components/HomeSection";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { PUBLIC_LIVE_STREAM_COLUMNS } from "@/lib/liveStreamAccess";
import { useRealtimeChannel } from "@/lib/realtime";
import { useShuffleBucket, shuffleBy } from "@/lib/shuffle";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export type Stream = { id: string; title: string; thumbnail_url: string | null; seller_id: string; stream_type: string | null; current_bid: number | null; category: string | null; promotion_active_until?: string | null; free_promotion_until?: string | null; cf_playback_hls?: string | null };

/** Homepage Live Now: public Live Auctions and Flex Live sessions streaming right now, the member's interests first. */
export type LiveSample = { streams: Stream[]; viewers: Record<string, number>; hosts: Record<string, string> };
export function HomeLiveNow({ interests, limit = 10, onEmpty, sample }: { interests: string[]; limit?: number; onEmpty?: (empty: boolean) => void; /** Development-only sample content for layout review. */ sample?: LiveSample | undefined }) {
  useTxLanguage();
  const { preferences } = useDiscoveryPreferences();
  const [all, setAll] = useState<Stream[]>([]);
  const [state, setState] = useState<"pending" | "ready" | "error">("pending");
  const [tick, setTick] = useState(0);
  const bucket = useShuffleBucket();
  const promotionNow = useExpiryTick(all.flatMap(s => [s.promotion_active_until, s.free_promotion_until]));
  const interestKey = interests.join(",");
  useEffect(() => {
    let cancelled = false;
    if (sample) { setAll(sample.streams); setState("ready"); return; }
    void (async () => {
      const { data, error } = await supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as "*")
        .eq("status", "live").eq("is_demo", false).eq("is_private", false)
        .order("created_at", { ascending: false }).limit(40);
      if (cancelled) return;
      setAll(error ? [] : ((data ?? []) as unknown as Stream[]));
      setState(error ? "error" : "ready");
    })();
    return () => { cancelled = true; };
  }, [tick, sample]);
  useRealtimeChannel({ name: "home-live-now" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "live_streams" } as never, () => setTick((n) => n + 1)));

  const streams = useMemo(() => {
    const wanted = preferences.enabled && interestKey ? interestKey.split(",") : [];
    const shuffled = shuffleBy(all.filter(s => discoveryAllowed(preferences, s.title, [s.category])), bucket);
    // Running paid promotions first, then free ones; the member's interests order the unpromoted shows.
    return rankLiveShows(shuffled, promotionNow, (a, b) => Number(wanted.includes(b.category ?? "")) - Number(wanted.includes(a.category ?? ""))).slice(0, limit);
  }, [all, bucket, interestKey, limit, preferences, promotionNow]);
  const ids = streams.map((s) => s.id).join(",");
  const viewers = useQuery({ queryKey: ["home-live-viewers", ids], enabled: streams.length > 0 && !sample, refetchInterval: 30_000, queryFn: async () => {
    const result = await supabase.rpc("live_stream_viewer_counts", { _stream_ids: ids.split(",") });
    if (result.error) throw new Error("Viewer counts unavailable.");
    return new Map((result.data ?? []).map((row) => [row.stream_id, row.viewers]));
  } });
  const none = state === "ready" && streams.length === 0;
  useEffect(() => { if (state === "ready") onEmpty?.(none); }, [state, none, onEmpty]);

  if (state === "pending") return <HomeNote role="status">{tx("Loading live shows…")}</HomeNote>;
  if (state === "error") return <HomeNote role="alert">{tx("Live shows are unavailable.")} <Button variant="link" onClick={() => setTick((n) => n + 1)}>{tx("Retry")}</Button></HomeNote>;
  if (!streams.length) return <HomeNote icon={Radio}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.live))}</HomeNote>;
  const watching = (id: string) => (sample ? tx("{{count}} watching", { count: sample.viewers[id] ?? 0 }) : viewers.data?.has(id) ? tx("{{count}} watching", { count: viewers.data.get(id) ?? 0 }) : tx("Viewer count unavailable"));
  // Compact previews in one row; the full viewing experience stays on the Live pages.
  return (
    <div className={HOME_ROW_WIDE} data-testid="home-live-now">
      {streams.map((s) => {
        const flex = s.stream_type === "show_off";
        const card = (
          <>
            <div className="relative aspect-video overflow-hidden bg-muted">
              {sample ? <LiveShowCover sellerId="" cover={s.thumbnail_url} title={s.title} /> : <LiveShowCover sellerId={s.seller_id} cover={s.thumbnail_url} title={s.title} hlsUrl={s.cf_playback_hls} preview className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />}
              <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-live px-2 py-0.5 text-[10px] font-bold text-live-foreground"><span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" />{flex ? tx("FLEX LIVE") : tx("LIVE AUCTION")}</span>
              {showTier(s, promotionNow) !== "organic" && <PromoCountdown endsAt={showTier(s, promotionNow) === "paid" ? s.promotion_active_until : s.free_promotion_until} prefix={showTier(s, promotionNow) === "paid" ? tx("Paid boost") : tx("Free boost")} className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2 py-1" />}
              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-semibold"><Users className="h-3 w-3" aria-hidden="true" />{watching(s.id)}</span>
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-3">
              <p className="line-clamp-1 text-sm font-bold">{s.title}</p>
              {sample ? <p className="truncate text-xs text-muted-foreground">@{sample.hosts[s.id] ?? "host"}</p> : <SellerBadge sellerId={s.seller_id} linkable={false} />}
              {!flex && Number(s.current_bid) > 0 && <p className="inline-flex items-center gap-1 text-xs font-semibold text-primary"><Gavel className="h-3.5 w-3.5" aria-hidden="true" />{tx("Current bid")} ${Number(s.current_bid).toFixed(0)}</p>}
            </div>
          </>
        );
        return sample
          ? <div key={s.id} className="home-card flex min-w-0 flex-col overflow-hidden">{card}</div>
          : <Link key={s.id} to="/live/$id" params={{ id: s.id }} aria-label={`Watch ${flex ? tx("Flex Live") : tx("Live Auction")}: ${s.title}`} className="home-card group flex min-w-0 flex-col overflow-hidden">{card}</Link>;
      })}
      <RailEnd className="w-40!" />
    </div>
  );
}
