import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Play, UserPlus } from "lucide-react";
import { brandLogo, brandHeaderLogo, BRAND_LOGO_SIZE } from "@/lib/brand";
import { BRAND_SLOGAN } from "@/lib/brandSlogan";
import { tx } from "@/lib/phase2Text";

/**
 * Signed-out homepage introduction: a compact branded welcome. The large black-and-gold hero with its
 * search, shortcuts and category tiles lives on the Marketplace and is not repeated here.
 */
export function HomeIntro() {
  const { t } = useTranslation();
  const part2 = t("home.headline_part_2");
  const cut = part2.lastIndexOf(" ");
  return (
    <header className="hero-stage relative isolate overflow-hidden border-b border-gold/25">
      <div className="mx-auto grid w-full max-w-5xl items-center gap-4 px-4 py-6 text-center sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8 sm:text-left lg:py-8">
        <img src={brandLogo} srcSet={`${brandHeaderLogo} 256w, ${brandLogo} 640w`} sizes="(min-width: 640px) 128px, 96px" alt="PullBid Live" {...BRAND_LOGO_SIZE} fetchPriority="high" className="mx-auto h-24 w-auto object-contain sm:h-32" />
        <div className="min-w-0">
          <h1 className="text-2xl font-black leading-tight sm:text-3xl">{t("home.headline_part_1")} {cut > 0 ? <>{part2.slice(0, cut)} <span className="text-gold">{part2.slice(cut + 1)}</span></> : <span className="text-gold">{part2}</span>}</h1>
          <p data-testid="brand-slogan" className="mt-2 text-sm font-black uppercase italic tracking-[0.08em] text-gold">{tx(BRAND_SLOGAN)}</p>
          <p className="mt-2 text-sm text-foreground/85">{t("home.subheadline")}</p>
          <p className="mt-2 text-xs text-muted-foreground">Watch live shows, shop the Marketplace, PB Store and PB Bazaar, keep your collection in the Vault and join the community — all with one account.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
            <Link to="/auth" search={{ mode: "signup" }} className="hero-cta-gold flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-black"><UserPlus className="h-4 w-4" aria-hidden="true" />{t("home.cta_sign_up")}</Link>
            <Link to="/live" className="hero-cta-dark flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-black"><Play className="h-4 w-4 fill-current" aria-hidden="true" />{t("home.cta_watch_live")}</Link>
            <Link to="/market" className="hero-cta-dark flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-black">{t("home.cta_browse_market")}</Link>
          </div>
        </div>
      </div>
    </header>
  );
}
