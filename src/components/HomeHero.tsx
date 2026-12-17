import { Link, useNavigate } from "@tanstack/react-router";
import { SmartSuggestions } from "@/components/SmartSuggestions";
import { useRecentSearches } from "@/hooks/useSmartSearch";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Compass, Gavel, GalleryHorizontalEnd, Lock, Play, Radio, ShoppingBag, ShoppingCart, Store, Tag, UserPlus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SellMenu } from "@/components/SellMenu";
import { brandLogo, BRAND_LOGO_SIZE } from "@/lib/brand";
import { BRAND_SLOGAN } from "@/lib/brandSlogan";
import { tx } from "@/lib/phase2Text";
import { HERO_AUCTIONS_SEARCH, HERO_BID_SEARCH, HERO_BUY_NOW_SEARCH, HERO_TILES, type HeroTile, type HeroTileKey } from "@/lib/homeHeroLinks";
import displayLeft from "@/assets/hero/display-left.webp";
import displayRight from "@/assets/hero/display-right.webp";
import tradingCards from "@/assets/hero/tile-trading-cards.webp";
import collectibles from "@/assets/hero/tile-collectibles.webp";
import electronics from "@/assets/hero/tile-electronics.webp";
import gaming from "@/assets/hero/tile-gaming.webp";
import sneakers from "@/assets/hero/tile-sneakers.webp";
import apparel from "@/assets/hero/tile-apparel.webp";
import homeKitchen from "@/assets/hero/tile-home-kitchen.webp";
import toys from "@/assets/hero/tile-toys.webp";
import beauty from "@/assets/hero/tile-beauty.webp";
import more from "@/assets/hero/tile-more.webp";

// Generic, unbranded product art on black; mix-blend-screen lets the black fall away.
const TILE_ART: Record<HeroTileKey, string> = {
  "trading-cards": tradingCards, collectibles, electronics, gaming, sneakers, apparel,
  "home-kitchen": homeKitchen, toys, beauty, more,
};

const TILE = "hero-tile group flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-center lg:py-3";

function TileBody({ tile }: { tile: HeroTile }) {
  const { t } = useTranslation();
  return (
    <>
      <img src={TILE_ART[tile.key]} alt="" width={224} height={224} loading="lazy"
        className="aspect-square w-full max-w-16 mix-blend-screen motion-safe:transition-transform motion-safe:group-hover:scale-110 lg:max-w-20" />
      <span className="w-full text-[10px] font-bold leading-tight tracking-tight sm:text-sm">{t(`home.tile_${tile.key}`, tile.label)}</span>
    </>
  );
}

function Tile({ tile, market }: { tile: HeroTile; market?: HeroMarket }) {
  // On the Marketplace a tile filters the results under the hero; it never leaves the page.
  if (market?.onCategory) {
    const selected = tile.key === "more" ? false : market.category === tile.key;
    return (
      <button type="button" aria-pressed={selected} data-hero-tile={tile.key} onClick={() => market.onCategory?.(tile.key)} className={TILE}>
        <TileBody tile={tile} />
      </button>
    );
  }
  return <Link to="/market" search={tile.key === "more" ? {} : { hero: tile.key }} className={TILE}><TileBody tile={tile} /></Link>;
}

/** When the hero sits on the Marketplace it drives that page's own search and scrolls to parts of it. */
export type HeroMarket = { query: string; onQuery: (q: string) => void; listingsId: string; exploreId: string; category?: string; onCategory?: (key: string) => void };

const toSection = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });

/**
 * The premium black-and-gold hero: standalone wordmark, headline, search, five shortcut pills,
 * Watch Live / Browse Market / Sign Up, the six division destinations, Explore PullBid Live and
 * ten category tiles. Every control is a real link or button to an existing page.
 */
export function HomeHero({ signedIn, extras, market }: { signedIn: boolean; extras?: ReactNode; market?: HeroMarket }) {
  const { t } = useTranslation();
  const [ownQuery, setOwnQuery] = useState('');
  const query = market ? market.query : ownQuery;
  const setQuery = market ? market.onQuery : setOwnQuery;
  const navigate = useNavigate();
  const [suggest, setSuggest] = useState(false);
  const marketHistory = useRecentSearches("market");
  const runSearch = (term: string) => {
    const words = term.trim();
    setSuggest(false);
    if (words) marketHistory.remember(words);
    if (market) { market.onQuery(words); toSection(market.listingsId); }
    else void navigate({ to: '/market', search: { q: words } });
  };
  const division = "hero-pill min-w-0 justify-center";
  const part2 = t("home.headline_part_2");
  const cut = part2.lastIndexOf(" ");
  const pillIcon = "h-4 w-4 shrink-0 text-gold";
  return (
    <header className="hero-stage relative isolate overflow-clip border-b border-gold/25">
      <div aria-hidden="true" className="hero-gold-arcs pointer-events-none absolute inset-0 -z-10" />

      <div className="relative mx-auto grid w-full max-w-7xl items-end gap-4 px-3 pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,36rem)_minmax(0,1fr)] lg:px-6 lg:pt-8">
        <img src={displayLeft} alt="" width={640} height={800} loading="lazy"
          className="hidden h-auto w-full max-w-80 justify-self-start mix-blend-screen lg:block" />

        <div className="flex min-w-0 flex-col items-center text-center">
          <img src={brandLogo} alt="PullBid Live" {...BRAND_LOGO_SIZE} fetchPriority="high"
            className="h-32 w-auto max-w-full object-contain sm:h-44 lg:h-56" />
          <h1 className="mt-2 text-2xl font-black leading-tight tracking-normal text-foreground sm:text-3xl lg:whitespace-nowrap lg:text-[1.75rem]">
            {t("home.headline_part_1")}{" "}
            {cut > 0 ? <>{part2.slice(0, cut)} <span className="text-gold">{part2.slice(cut + 1)}</span></> : <span className="text-gold">{part2}</span>}
          </h1>
          <p className="mt-2 max-w-xl text-sm text-foreground/85 lg:text-base">{t("home.subheadline")}</p>

          {/* Marketplace Search: listings, categories, brands and sellers. */}
          <form role="search" className="relative z-20 mt-4 flex w-full max-w-lg items-center gap-2" onSubmit={e => { e.preventDefault(); runSearch(query); }}>
            <div className="relative min-w-0 flex-1">
              <Input aria-label="Search products and collectibles" autoComplete="off" value={query} onChange={e => { setQuery(e.target.value); setSuggest(true); }} onFocus={() => setSuggest(true)} onBlur={() => window.setTimeout(() => setSuggest(false), 150)} onKeyDown={e => { if (e.key === 'Escape') setSuggest(false); }} maxLength={200} placeholder="Search products, brands, stores…" />
              <SmartSuggestions scope="market" term={query} open={suggest} onPick={runSearch} onDone={() => setSuggest(false)} />
            </div>
            <Button type="submit" size="icon" aria-label="Search marketplace"><Search /></Button>
          </form>
          <nav aria-label={t("home.hero_nav", "Shop, sell and bid")} className="mt-4 flex flex-wrap justify-center gap-2">
            <Link to="/live" className="hero-pill">
              <Radio className="h-4 w-4 shrink-0 text-live" aria-hidden="true" />{t("home.pill_live_shopping", "Live Shopping")}
            </Link>
            <Link to="/market" search={HERO_BUY_NOW_SEARCH} className="hero-pill">
              <ShoppingCart className={pillIcon} aria-hidden="true" />{t("home.pill_buy_now", "Buy Now")}
            </Link>
            <SellMenu renderTrigger={(open) => (
              <button type="button" onClick={open} className="hero-pill">
                <Tag className={pillIcon} aria-hidden="true" />{t("nav.sell")}
              </button>
            )} />
            <Link to="/market" search={HERO_BID_SEARCH} className="hero-pill">
              <Gavel className={pillIcon} aria-hidden="true" />{t("home.pill_bid", "Bid")}
            </Link>
            <Link to="/market" search={HERO_AUCTIONS_SEARCH} className="hero-pill">
              <Gavel className={pillIcon} aria-hidden="true" />{t("home.pill_auctions", "Auctions")}
            </Link>
          </nav>

          <div className="mt-4 grid w-full max-w-lg grid-cols-2 gap-3">
            <Link to="/live" className="hero-cta-gold flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-3 text-base font-black">
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />{t("home.cta_watch_live")}
            </Link>
            {signedIn ? (
              market
                ? <button type="button" onClick={() => toSection(market.listingsId)} className="hero-cta-dark flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-3 text-base font-black">{t("home.cta_browse_market")}</button>
                : <Link to="/market" className="hero-cta-dark flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-3 text-base font-black">{t("home.cta_browse_market")}</Link>
            ) : (
              <Link to="/auth" search={{ mode: "signup" }} className="hero-cta-dark flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-3 text-base font-black">
                <UserPlus className="h-5 w-5" aria-hidden="true" />{t("home.cta_sign_up")}
              </Link>
            )}
          </div>

          <nav aria-label="PullBid Live divisions" className="mt-4 grid w-full max-w-lg grid-cols-3 gap-2 sm:flex sm:max-w-none sm:flex-wrap sm:justify-center">
            <Link to="/live" className={division}><Radio className="h-4 w-4 shrink-0 text-live" aria-hidden="true" />{t("nav.live", "Live")}</Link>
            {market
              ? <button type="button" onClick={() => toSection(market.listingsId)} className={division}><Store className={pillIcon} aria-hidden="true" />{t("nav.market", "Market")}</button>
              : <Link to="/market" className={division}><Store className={pillIcon} aria-hidden="true" />{t("nav.market", "Market")}</Link>}
            <Link to="/pb-hub" className={division}><GalleryHorizontalEnd className={pillIcon} aria-hidden="true" />PB Hub</Link>
            <Link to="/bazaar" className={division}><ShoppingBag className={pillIcon} aria-hidden="true" />PB Bazaar</Link>
            <Link to="/vault" className={division}><Lock className={pillIcon} aria-hidden="true" />{t("nav.vault", "Vault")}</Link>
            <SellMenu renderTrigger={(open) => (
              <button type="button" onClick={open} className={division}><Tag className={pillIcon} aria-hidden="true" />{t("nav.sell")}</button>
            )} />
          </nav>
          {market && (
            <button type="button" onClick={() => toSection(market.exploreId)} className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-gold underline-offset-4 hover:underline">
              <Compass className="h-4 w-4" aria-hidden="true" />{t("home.explore_title", "Explore PullBid Live")}
            </button>
          )}
        </div>

        <img src={displayRight} alt="" width={640} height={800} loading="lazy"
          className="hidden h-auto w-full max-w-80 justify-self-end mix-blend-screen lg:block" />
      </div>

      <nav aria-label={t("home.hero_categories", "Shop by category")} className="relative mx-auto mt-5 grid w-full max-w-7xl grid-cols-5 gap-1.5 px-3 sm:gap-2 lg:grid-cols-10 lg:gap-3 lg:px-6">
        {HERO_TILES.map((tile) => <Tile key={tile.key} tile={tile} {...(market ? { market } : {})} />)}
      </nav>

      <div className="relative mx-auto mt-7 flex w-full max-w-3xl items-center gap-3 px-4 lg:mt-8">
        <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-linear-to-r from-transparent to-gold/60" />
        <p data-testid="brand-slogan" className="min-w-0 max-w-[80%] text-balance text-center text-xs font-black uppercase italic tracking-[0.12em] text-gold sm:text-sm sm:tracking-[0.2em] lg:text-base">
          {tx(BRAND_SLOGAN)}
        </p>
        <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-linear-to-l from-transparent to-gold/60" />
      </div>

      {extras ? <div className="relative mx-auto mt-4 flex w-full max-w-md flex-col items-center px-4">{extras}</div> : null}
      <div className="h-7" />
    </header>
  );
}
