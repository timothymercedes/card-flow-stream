import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { HomeFixtures } from "@/lib/homeFixtures";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight, Calendar, CircleDot, Clapperboard, Flame, GalleryHorizontalEnd, Gem, Radio, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles, Tag, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useHomeLayout } from "@/hooks/useHomeLayout";
import { useNearViewport } from "@/hooks/useNearViewport";
import { HOME_SECTION_LABEL, visibleHomeSections, type HomeSectionKey } from "@/lib/homeLayout";
import { HomeSection, HomeNote } from "@/components/HomeSection";
import { HomeIntro } from "@/components/HomeIntro";
import { PersonalizeBanner } from "@/components/PersonalizeBanner";
import { HomeQuickAccess } from "@/components/HomeQuickAccess";
import { HomeSocialPreview } from "@/components/HomeSocialPreview";
import { HomeReels } from "@/components/HomeReels";
import { HomeRecentlySold } from "@/components/HomeDiscoveryRows";
import { usePbStoreOpen } from "@/hooks/usePbStoreOpen";
import { HomeMarketNew, HomePbHub, HomePublicVault, HomeTrendingMarket } from "@/components/HomeRows";
import { HomeLiveNow } from "@/components/HomeLiveNow";
import { HomeBazaar, HomePbTrade, HomeUpcomingShows } from "@/components/HomeMoreRows";
import { HomeRecommended } from "@/components/HomeRecommended";
import { ExplorePullBid } from "@/components/ExplorePullBid";
import { HomeAdvantage } from "@/components/HomeAdvantage";
import { StoryRail } from "@/components/StoryRail";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { inspirationLanguage, inspirationText, loadInspiration, localDayNumber, welcomeFor, welcomeName } from "@/lib/smartWelcome";
import { takenBefore, type HomeClaims, type HomeClaimSection } from "@/lib/homeDedupe";

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "PullBid Live — Stories, Community, Live Shows & Shopping" },
      { name: "description", content: "Stories, Live Now, Community, Reels, Trending Marketplace, new Marketplace listings, PB Store, public Vaults, recent sales and recommendations on PullBid Live." },
      { property: "og:title", content: "PullBid Live — Community, Live Shows, Shopping & Collecting" },
      { property: "og:description", content: "Community, live shows, the Marketplace, PB Store and public Vaults on PullBid Live." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

type SectionInfo = { subtitle: string; to: string; search?: Record<string, unknown>; icon: ComponentType<{ className?: string }>; accent?: "primary" | "highlight" | "live" };
const SECTION_INFO: Record<HomeSectionKey, SectionInfo> = {
  stories: { subtitle: "", to: "/stories", icon: CircleDot, accent: "highlight" },
  community: { subtitle: "Posts, photos and videos from members", to: "/feed", icon: Users, accent: "highlight" },
  reels: { subtitle: "Short videos from creators on every topic", to: "/reels", icon: Clapperboard, accent: "highlight" },
  trending: { subtitle: "Listings their sellers are promoting right now", to: "/trending", icon: Flame },
  live: { subtitle: "Live Auctions and Flex Live streaming right now", to: "/live", icon: Radio, accent: "live" },
  upcoming: { subtitle: "Scheduled shows, the nearest start first", to: "/live", icon: Calendar, accent: "live" },
  market: { subtitle: "Recently Added", to: "/market", icon: Tag },
  hub: { subtitle: "Trading cards and sealed products at fixed prices", to: "/shop", icon: GalleryHorizontalEnd, accent: "highlight" },
  bazaar: { subtitle: "New retail products at fixed prices", to: "/bazaar", icon: ShoppingCart },
  trade: { subtitle: "Items members opened for trade", to: "/trades", icon: ArrowLeftRight, accent: "highlight" },
  sold: { subtitle: "Paid, verified sales at the price actually paid", to: "/sold", icon: ShoppingBag },
  recommended: { subtitle: "Picked from your interests", to: "/market", icon: Sparkles },
  vault: { subtitle: "Collections members chose to share", to: "/vault/discover", icon: Gem, accent: "highlight" },
};

/** The card after the last entry of each row. */
const END_LABEL: Record<HomeSectionKey, string> = {
  stories: "View All Stories", community: "View All Community Posts", reels: "Watch All Reels", trending: "View All Trending Items",
  live: "View All Live Shows", market: "Explore Marketplace", hub: "Explore PB Store", sold: "View All Recently Sold",
  recommended: "View All Recommendations", vault: "Explore Public Vaults", upcoming: "View All Upcoming Shows", bazaar: "Explore PB Bazaar", trade: "Explore PB Trade",
};

/** Sections below the first two start loading only when the visitor scrolls near them. */
function WhenNear({ eager, children }: { eager: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref);
  return eager || near ? <>{children}</> : <div ref={ref} className="min-h-24" aria-hidden="true" />;
}

function Home() {
  const { profile, user } = useAuth();
  const { t } = useTranslation();
  const { layout } = useHomeLayout(user?.id);
  const interests = (profile?.interests as string[] | undefined) ?? [];
  const language = useTxLanguage();
  // Smart Welcome: one greeting per local day, chosen from what the account already says (approved seller,
  // interests). The chosen display name is the member's own social identity row; never the email or legal name.
  const [now, setNow] = useState(0);
  useEffect(() => { setNow(Date.now()); }, []);
  const displayName = useQuery({ queryKey: ["home-display-name", user?.id], enabled: !!user, staleTime: 300_000, retry: false,
    queryFn: async () => ((await supabase.from("personal_social_identities").select("display_name").eq("user_id", user!.id).maybeSingle()).data?.display_name as string | undefined) ?? null });
  const welcomeDay = user && profile && now > 0 && !displayName.isPending
    ? welcomeFor({ id: user.id, sellerApproved: (profile as { seller_status?: string }).seller_status === "approved", interests }, new Date(now)) : null;
  // The day's subtitle comes from the library for the member's language, loaded only when Home needs it.
  const inspiration = useQuery({ queryKey: ["home-inspiration", inspirationLanguage(language)], enabled: !!user, staleTime: Infinity, retry: false, queryFn: () => loadInspiration(language) });
  const subtitle = welcomeDay ? inspirationText(inspiration.data, welcomeDay) : null;
  const welcome = subtitle ? welcomeDay : null;
  const welcomeLabel = welcomeName(displayName.data, profile?.username);
  // Until the day's greeting is known the heading keeps its place without text, so nothing jumps; if it cannot load, the usual greeting shows.
  const welcomePending = !welcome && !inspiration.isError && (now === 0 || !profile || displayName.isPending || inspiration.isPending);
  // The greeting belongs to the member's local day: turn it over at their midnight and when they come back to the tab.
  useEffect(() => {
    if (now === 0) return;
    const refresh = () => setNow((prev) => (prev > 0 && localDayNumber(new Date(prev)) !== localDayNumber(new Date()) ? Date.now() : prev));
    const next = new Date(); next.setHours(24, 0, 1, 0);
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1000, next.getTime() - Date.now()));
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [now]);
  // Home content distribution: each listing section reports what it shows, and the sections placed after it
  // (Trending, then Marketplace, then PB Store, then Recommended) prefer items nobody showed yet.
  const [claims, setClaims] = useState<HomeClaims>({});
  const claim = useCallback((section: HomeClaimSection, keys: string[]) => setClaims((prev) => ((prev[section] ?? []).join("\n") === keys.join("\n") ? prev : { ...prev, [section]: keys })), []);
  const onTrendingShown = useCallback((ids: string[]) => claim("trending", ids.map((id) => `listing:${id}`)), [claim]);
  const onMarketShown = useCallback((keys: string[]) => claim("market", keys), [claim]);
  const onHubShown = useCallback((keys: string[]) => claim("hub", keys), [claim]);
  const onCommunityShown = useCallback((keys: string[]) => claim("community", keys), [claim]);
  const takenForVault = useMemo(() => takenBefore(claims, "vault"), [claims]);
  const takenForMarket = useMemo(() => takenBefore(claims, "market"), [claims]);
  const takenForHub = useMemo(() => takenBefore(claims, "hub"), [claims]);
  const shownListingIds = useMemo(() => [...takenBefore(claims, "recommended")].flatMap((k) => (k.startsWith("listing:") ? [k.slice(8)] : [])), [claims]);
  const sections = visibleHomeSections(layout);
  // PB Store keeps its Home section, shown once the Owner has opened the store.
  const pbStoreOpen = usePbStoreOpen();
  // Development builds only: /?sample=home fills the rows with labelled sample content for layout review.
  // A published build never loads the sample file, and nothing here is saved or shown to anyone else.
  const [fx, setFx] = useState<HomeFixtures | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV || new URLSearchParams(window.location.search).get("sample") !== "home") return;
    let live = true;
    void import("@/lib/homeFixtures").then((m) => { if (live) setFx(m.HOME_FIXTURES); });
    return () => { live = false; };
  }, []);

  const body = (key: HomeSectionKey) => {
    switch (key) {
      case "stories": return fx ? (
        <div className="home-rail no-scrollbar flex gap-3 overflow-x-auto" role="list" aria-label="Sample stories" data-testid="sample-stories">
          {fx.stories.map((st) => (
            <div key={st.username} role="listitem" className="flex shrink-0 flex-col items-center gap-1">
              <span className={`flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 ${st.unread ? "border-gold" : "border-border"}`}>
                <img src={st.picture} alt="" className="h-[60px] w-[60px] rounded-full object-cover" />
              </span>
              <span className={`max-w-[68px] truncate text-[10px] ${st.unread ? "font-bold" : "text-muted-foreground"}`}>{st.username}</span>
            </div>
          ))}
        </div>
      ) : <StoryRail gold label="Stories" limit={10} />;
      case "community": return <HomeSocialPreview onShown={onCommunityShown} />;
      case "reels": return <HomeReels limit={10} />;
      case "trending": return <HomeTrendingMarket onShown={onTrendingShown} sample={fx?.trending} />;
      case "live": return <HomeLiveNow interests={interests} sample={fx?.live} />;
      case "market": return <HomeMarketNew sample={fx?.market} taken={takenForMarket} onShown={onMarketShown} />;
      case "hub": return <HomePbHub sample={fx?.hub} taken={takenForHub} onShown={onHubShown} />;
      case "upcoming": return <HomeUpcomingShows />;
      case "bazaar": return <HomeBazaar />;
      case "trade": return <HomePbTrade viewerId={user?.id ?? null} />;
      case "sold": return <HomeRecentlySold sample={fx?.sold} />;
      case "recommended": return <HomeRecommended interests={interests} exclude={fx ? [] : shownListingIds} sample={fx?.recommended} />;
      case "vault": return <HomePublicVault sample={fx?.vault} taken={takenForVault} />;
    }
  };

  return (
    <AppShell fullBleed>
      <div className="w-full">
        {user ? (
          <div className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 lg:px-6">
            <div className="min-w-0">
              <h1 data-testid="smart-welcome-title" className={`line-clamp-3 break-words text-xl font-black tracking-tight sm:line-clamp-2 lg:text-2xl ${welcomePending ? "invisible" : ""}`}>{welcome ? (welcomeLabel ? tx(welcome.greeting.title, { name: welcomeLabel }) : tx(welcome.greeting.plain)) : profile?.username ? tx("Welcome back, @{{label}}", { label: profile.username }) : "Welcome back"}</h1>
              <p data-testid="smart-welcome-subtitle" className={`text-xs text-muted-foreground sm:text-sm ${welcomePending ? "invisible" : ""}`}>{subtitle ?? "Here is what is happening on PullBid Live."}</p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
              <Link to="/appearance"><SlidersHorizontal className="h-4 w-4" /> Customize Home</Link>
            </Button>
          </div>
        ) : <HomeIntro />}
        <PersonalizeBanner />
        <HomeQuickAccess />

        {fx && (
          <div className="mx-auto w-full max-w-7xl px-4 pb-3 lg:px-6" data-testid="sample-banner">
            <p role="note" className="rounded-xl border border-gold/50 bg-gold/10 px-3 py-2 text-xs font-semibold text-gold">Sample content for layout review. Not real activity: nothing here is saved, for sale or visible to anyone else. Remove “?sample=home” from the address to see the real Home.</p>
          </div>
        )}

        {/* Every section keeps its title and stays on Home; one with nothing to show yet says so in a short note. */}
        {sections.filter(key => key !== "hub" || pbStoreOpen).map((key, index) => {
          const info = SECTION_INFO[key];
          return (
            <HomeSection key={key} id={`home-${key}`} title={tx(HOME_SECTION_LABEL[key])} {...(info.subtitle ? { subtitle: tx(info.subtitle) } : {})} to={info.to} {...(info.search ? { search: info.search } : {})} icon={info.icon} accent={info.accent ?? "primary"}
              seeAllLabel={key === "reels" ? "Watch Reels" : "View All"} endLabel={tx(END_LABEL[key])} compact={key === "stories"} shade={index % 2 === 1}>
              <WhenNear eager={index < 3}>{body(key)}</WhenNear>
            </HomeSection>
          );
        })}

        {sections.length === 0 && (
          <div className="mx-auto w-full max-w-7xl px-4 py-8 lg:px-6">
            <HomeNote icon={Sparkles}>
              Every Home section is hidden.
              <span className="mt-3 flex flex-wrap justify-center gap-2">
                <Button asChild size="sm"><Link to="/market">Browse the Marketplace</Link></Button>
                <Button asChild size="sm" variant="outline"><Link to="/feed">Open Community</Link></Button>
                {user && <Button asChild size="sm" variant="outline"><Link to="/appearance">Customize Home</Link></Button>}
              </span>
            </HomeNote>
          </div>
        )}

        {!user && <ExplorePullBid />}

        <HomeAdvantage />

        <footer className="border-t border-border px-4 py-8 text-center text-[11px] text-muted-foreground">
          <div className="flex items-center justify-center gap-1.5"><Users className="h-3 w-3" /> {t("home.footer_built_by")}</div>
          <p className="mt-1">© {new Date().getFullYear()} PullBid Live</p>
        </footer>
      </div>
    </AppShell>
  );
}
