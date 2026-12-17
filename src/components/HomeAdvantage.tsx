import { Link } from "@tanstack/react-router";
import { Award, HeartHandshake, Layers, Rocket } from "lucide-react";
import { EcosystemDiagram } from "@/components/pricing/EcosystemDiagram";
import { APPROVED_FEE_SCHEDULE as S, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { tx } from "@/lib/phase2Text";
import { SELLER_TIERS, SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, ratePct } from "@/lib/sellerTiers";
import { TierStatusNote } from "@/components/pricing/SellerTierTable";

/** Home: the ecosystem diagram and a compact "why PullBid Live" strip. One band at the end of Home, after the member's own sections. */
export function HomeAdvantage() {
  const lowest = SELLER_TIERS[SELLER_TIERS.length - 1]!;
  const points = [
    { icon: Award, title: SELLER_TIERS_ACTIVE ? tx("Six seller tiers") : tx("Six seller tiers — coming soon"), text: tx("Selling fees from {{start}} down to {{low}}, one table for every category.", { start: ratePct(STANDARD_RATE_BPS), low: ratePct(lowest.rateBps) }) },
    { icon: Rocket, title: tx("New seller promotion"), text: tx("{{rate}} for your first {{days}} days or {{cap}} in delivered sales.", { rate: feePct(S.firstTimeSeller.rate), days: S.firstTimeSeller.days, cap: feeUsd(S.firstTimeSeller.capCents) }) },
    { icon: Layers, title: tx("Marketplace and Live together"), text: tx("Sales from both count toward the same tier.") },
    { icon: HeartHandshake, title: tx("Community first"), text: tx("Follow, post, watch and chat without buying or selling.") },
  ];
  return (
    <section data-testid="home-advantage" aria-label={tx("Why PullBid Live")} className="border-t border-border">
      <div className="mx-auto w-full max-w-7xl space-y-4 px-4 py-8 lg:px-6">
        <EcosystemDiagram compact />
        <div className="grid gap-3 rounded-2xl border border-gold/40 bg-black p-4 text-white sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-center">
          {points.map((p) => (
            <div key={p.title} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <p.icon className="mt-0.5 h-5 w-5 text-gold" aria-hidden="true" />
              <p className="min-w-0 text-sm"><span className="block font-bold text-gold">{p.title}</span><span className="text-white/75">{p.text}</span></p>
            </div>
          ))}
          <Link to="/seller-tiers" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-gold px-4 text-sm font-bold text-gold-foreground sm:col-span-2 lg:col-span-1">{tx("Seller Tiers & Benefits")}</Link>
        </div>
        <TierStatusNote />
      </div>
    </section>
  );
}
