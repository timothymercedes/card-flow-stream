import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Package, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SellerBadge } from "@/components/SellerBadge";
import { HomeNote, HOME_ROW } from "@/components/HomeSection";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { prioritizeInterestListings } from "@/lib/departmentInterests";
import { useShuffleBucket, shuffleBy } from "@/lib/shuffle";

type Row = { id: string; title: string; image_url: string | null; seller_id: string; is_demo?: boolean | null; department?: string | null; category?: string | null } & Record<string, unknown>;

/**
 * Homepage Recommended For You: active public Marketplace listings, the member's chosen interests
 * first. Listings already shown in Trending are left out so the page does not repeat itself.
 */
export function HomeRecommended({ interests, exclude, limit = 10, onEmpty }: { interests: string[]; exclude: string[]; limit?: number; onEmpty?: (empty: boolean) => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const bucket = useShuffleBucket();
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Only listings any visitor could see: staff sessions can read expired or private rows, which must never surface here.
      const { data, error } = await supabase.from("listings")
        .select("id,title,image_url,seller_id,price,buy_now_price,is_auction,listing_type,accepts_offers,accepts_trades,current_bid,starting_bid,created_at,quantity,sold_count,category,is_demo")
        .eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null)
        .gt("expires_at", new Date().toISOString()).not("auction_status", "in", "(draft,private,cancelled)")
        .order("created_at", { ascending: false }).limit(80);
      if (cancelled) return;
      setFailed(!!error);
      setRows(((data ?? []) as unknown as Row[]).filter((l) => isPublicListingVisible(l as never)));
    })();
    return () => { cancelled = true; };
  }, []);
  const interestKey = interests.join(","); const excludeKey = exclude.join(",");
  const shown = useMemo(() => {
    const skip = new Set(excludeKey ? excludeKey.split(",") : []);
    return prioritizeInterestListings(shuffleBy(rows ?? [], bucket), interestKey ? interestKey.split(",") : []).filter((l) => !skip.has(l.id)).slice(0, limit);
  }, [rows, bucket, interestKey, excludeKey, limit]);
  const none = rows !== null && !failed && shown.length === 0;
  useEffect(() => { if (rows !== null && !failed) onEmpty?.(none); }, [rows, failed, none, onEmpty]);
  if (failed) return <HomeNote role="alert" tone="error">Recommendations couldn’t load.</HomeNote>;
  if (rows === null) return <HomeNote icon={Sparkles} role="status">Loading recommendations…</HomeNote>;
  if (!shown.length) return <HomeNote icon={Sparkles}>{HOME_EMPTY_TEXT.recommended}</HomeNote>;
  return (
    <div className={HOME_ROW} data-testid="home-recommended">
      {shown.map((l) => {
        const display = getListingPriceDisplay(l as never, true);
        return (
          <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="home-card group flex h-full min-w-0 flex-col overflow-hidden">
            <div className="aspect-square overflow-hidden bg-muted">
              {l.image_url ? <img src={l.image_url} alt={l.title} loading="lazy" decoding="async" className="h-full w-full object-contain p-1 transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center"><Package className="h-7 w-7 text-primary/70" /></div>}
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-3">
              <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{l.title}</p>
              {display.kind === "offer"
                ? <span className="inline-flex w-fit rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">{t("home.make_offer")}</span>
                : <p className="text-base font-black text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>}
              <div className="mt-auto pt-1"><SellerBadge sellerId={l.seller_id} linkable={false} className="max-w-full flex-wrap" /></div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
