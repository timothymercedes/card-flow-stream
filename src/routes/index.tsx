import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Clapperboard, Flame, Radio, ShoppingBag, SlidersHorizontal, Sparkles, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useHomeLayout } from "@/hooks/useHomeLayout";
import { useNearViewport } from "@/hooks/useNearViewport";
import { HOME_SECTION_LABEL, visibleHomeSections, type HomeSectionKey } from "@/lib/homeLayout";
import { HomeSection, HomeNote } from "@/components/HomeSection";
import { HomeIntro } from "@/components/HomeIntro";
import { HomeSocialPreview } from "@/components/HomeSocialPreview";
import { HomeRecentlySold, HomeTrending } from "@/components/HomeDiscoveryRows";
import { HomeLiveNow } from "@/components/HomeLiveNow";
import { HomeReels } from "@/components/HomeReels";
import { HomeRecommended } from "@/components/HomeRecommended";
import { ExplorePullBid } from "@/components/ExplorePullBid";
import { StoryRail } from "@/components/StoryRail";

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "PullBid Live — Stories, Community, Live Shows & Shopping" },
      { name: "description", content: "See what the PullBid Live community is posting, what is trending, who is live now, new Reels and recent sales." },
      { property: "og:title", content: "PullBid Live — Community, Live Shows, Shopping & Collecting" },
      { property: "og:description", content: "Community posts, trending products, live shows, Reels and recent sales on PullBid Live." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

type SectionInfo = { subtitle: string; to: string; icon: ComponentType<{ className?: string }>; accent?: "primary" | "highlight" | "live" };
type BandKey = Exclude<HomeSectionKey, "stories">;
const SECTION_INFO: Record<BandKey, SectionInfo> = {
  community: { subtitle: "Latest posts and collector talk from members", to: "/feed", icon: Users, accent: "highlight" },
  trending: { subtitle: "What members are bidding on, offering on, saving and buying across PullBid Live", to: "/market", icon: Flame },
  live: { subtitle: "Live Auctions and Flex Live sessions streaming right now", to: "/live", icon: Radio, accent: "live" },
  reels: { subtitle: "New short videos from members", to: "/reels", icon: Clapperboard, accent: "highlight" },
  sold: { subtitle: "Paid, verified sales at the price actually paid", to: "/market", icon: ShoppingBag },
  recommended: { subtitle: "Marketplace listings picked from your interests", to: "/market", icon: Sparkles },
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
  const [empty, setEmpty] = useState<Partial<Record<HomeSectionKey, boolean>>>({});
  const [trendingIds, setTrendingIds] = useState<string[]>([]);
  const mark = useCallback((key: HomeSectionKey) => (isEmpty: boolean) => setEmpty((prev) => (prev[key] === isEmpty ? prev : { ...prev, [key]: isEmpty })), []);
  // One stable callback per section, so a section does not reload because the page re-rendered.
  const marks = useRef<Partial<Record<HomeSectionKey, (isEmpty: boolean) => void>>>({});
  const onEmpty = (key: HomeSectionKey) => (marks.current[key] ??= mark(key));
  const onTrendingShown = useCallback((ids: string[]) => setTrendingIds((prev) => (prev.join(",") === ids.join(",") ? prev : ids)), []);

  const sections = visibleHomeSections(layout);
  const onScreen = sections.filter((k) => k !== "stories" && !empty[k]);
  const bands = sections.filter((k) => k !== "stories");
  const allEmpty = bands.length > 0 && bands.every((k) => empty[k]);

  const body = (key: BandKey) => {
    switch (key) {
      case "community": return <HomeSocialPreview onEmpty={onEmpty(key)} />;
      case "trending": return <HomeTrending limit={5} onEmpty={onEmpty(key)} onShown={onTrendingShown} />;
      case "live": return <HomeLiveNow interests={interests} onEmpty={onEmpty(key)} />;
      case "reels": return <HomeReels onEmpty={onEmpty(key)} />;
      case "sold": return <HomeRecentlySold onEmpty={onEmpty(key)} />;
      case "recommended": return <HomeRecommended interests={interests} exclude={trendingIds} onEmpty={onEmpty(key)} />;
    }
  };

  return (
    <AppShell fullBleed>
      <div className="w-full">
        {user ? (
          <div className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 lg:px-6">
            <div className="min-w-0">
              <h1 className="truncate text-xl font-black tracking-tight lg:text-2xl">{profile?.username ? `Welcome back, @${profile.username}` : "Welcome back"}</h1>
              <p className="text-xs text-muted-foreground sm:text-sm">Here is what is happening on PullBid Live.</p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
              <Link to="/appearance"><SlidersHorizontal className="h-4 w-4" /> Customize Home</Link>
            </Button>
            {profile && interests.length === 0 && (
              <Link to="/onboarding" className="col-span-2 flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 p-2.5 text-xs font-semibold text-primary">
                <Sparkles className="h-4 w-4" /> {t("home.personalize_cta")}
              </Link>
            )}
          </div>
        ) : <HomeIntro />}

        {sections.map((key, index) => {
          // Stories is a compact row of circles, never a full-sized section.
          if (key === "stories") return (
            <div key={key} id="home-stories" className="border-t border-border/60">
              <div className="mx-auto w-full max-w-7xl px-4 py-3 lg:px-6"><StoryRail gold label="Stories" /></div>
            </div>
          );
          const info = SECTION_INFO[key];
          return (
            <HomeSection key={key} id={`home-${key}`} title={HOME_SECTION_LABEL[key]} subtitle={info.subtitle} to={info.to} icon={info.icon} accent={info.accent ?? "primary"}
              seeAllLabel="View All" collapsed={!!empty[key]} shade={onScreen.indexOf(key) % 2 === 1}>
              <WhenNear eager={index < 3}>{body(key)}</WhenNear>
            </HomeSection>
          );
        })}

        {(allEmpty || bands.length === 0) && (
          <div className="mx-auto w-full max-w-7xl px-4 py-8 lg:px-6">
            <HomeNote icon={Sparkles}>
              {bands.length === 0 ? "Every Home section is hidden." : "There is no new activity to show right now."}
              <span className="mt-3 flex flex-wrap justify-center gap-2">
                <Button asChild size="sm"><Link to="/market">Browse the Marketplace</Link></Button>
                <Button asChild size="sm" variant="outline"><Link to="/feed">Open Community</Link></Button>
                {user && <Button asChild size="sm" variant="outline"><Link to="/appearance">Customize Home</Link></Button>}
              </span>
            </HomeNote>
          </div>
        )}

        {!user && <ExplorePullBid />}

        <footer className="border-t border-border px-4 py-8 text-center text-[11px] text-muted-foreground">
          <div className="flex items-center justify-center gap-1.5"><Users className="h-3 w-3" /> {t("home.footer_built_by")}</div>
          <p className="mt-1">© {new Date().getFullYear()} PullBid Live</p>
        </footer>
      </div>
    </AppShell>
  );
}
