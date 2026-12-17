import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Compass, GalleryHorizontalEnd, Gavel, Lock, Radio, ShoppingBag, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HomeSection } from "@/components/HomeSection";
import { useTour } from "@/components/MascotGuide";

const DIVISIONS = [
  { key: "live", to: "/live", icon: Radio, name: "Live", desc: "Live shows, hosts and real-time auctions." },
  { key: "market", to: "/market", icon: Gavel, name: "Marketplace", desc: "Buy and sell collectibles with other collectors." },
  { key: "bazaar", to: "/bazaar", icon: ShoppingBag, name: "PB Bazaar", desc: "Everyday merchandise at fixed prices." },
  { key: "store", to: "/pb-hub", icon: GalleryHorizontalEnd, name: "PB Hub", desc: "A new PullBid Live division. Coming soon.", soon: true },
  { key: "social", to: "/feed", icon: Users, name: "PB Social", desc: "Collectors, stories and community posts." },
  { key: "vault", to: "/vault", icon: Lock, name: "Vault", desc: "Organize your card collection." },
] as const;

/** Explore PullBid Live: the six divisions and the guided tours, which point at these cards. */
export function ExplorePullBid({ id }: { id?: string }) {
  const { startTour } = useTour();
  const { t } = useTranslation();
  return (
    <HomeSection {...(id ? { id } : {})} title={t("home.explore_title", "Explore PullBid Live")} subtitle="Every part of PullBid Live in one place" icon={Compass} dataTour="divisions" action={
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => startTour("platform-quick", true)}><Compass className="mr-1 h-3.5 w-3.5" />{t("home.quick_tour", "Quick Tour")}</Button>
        <Button size="sm" variant="outline" onClick={() => startTour("platform-full", true)}>{t("home.full_tour", "Full Tour")}</Button>
      </div>
    }>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {DIVISIONS.map((d) => (
          <Link key={d.key} to={d.to} data-tour={`div-${d.key}`} className="home-card group p-4">
            <d.icon className="h-5 w-5 text-primary" />
            <p className="mt-2 flex items-center gap-1.5 text-sm font-bold">{t(`home.div_${d.key}_name`, d.name)}{"soon" in d && d.soon && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase text-muted-foreground">{t("home.soon", "Soon")}</span>}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{t(`home.div_${d.key}_desc`, d.desc)}</p>
          </Link>
        ))}
      </div>
    </HomeSection>
  );
}
