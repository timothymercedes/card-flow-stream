import { Check, Clock } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { TIER_PROMOTION as P, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { LOWEST_TIER as lowest, PROTECTION_DAYS, STANDARD_RATE_BPS, ratePct } from "@/lib/sellerTiers";

/** `ours` is an English sentence translated at render; `vars` fill its {{…}} and `tier` is a tier name, translated too. */
type Row = { feature: string; ours: string; vars?: Record<string, string | number>; tier?: string; soon?: boolean };
export const VARIES = "Varies by platform";

/** What PullBid Live offers, by area. The other column never names a company and never says a feature is missing elsewhere. */
export const COMPARISON_GROUPS: readonly { title: string; rows: readonly Row[] }[] = [
  { title: "Financial benefits", rows: [
    { feature: "Starting selling fee", ours: "{{rate}} ({{tier}})", vars: { rate: ratePct(STANDARD_RATE_BPS) }, tier: "Standard" },
    { feature: "Lowest regular selling fee", ours: "{{rate}} ({{tier}})", vars: { rate: ratePct(lowest.rateBps) }, tier: lowest.name },
    { feature: "Universal category qualification", ours: "One tier table for every eligible category" },
    { feature: "First-time seller promotion", ours: "{{rate}} for {{days}} days or {{cap}} in delivered sales, whichever comes first", vars: { rate: feePct(P.rate), days: P.days, cap: feeUsd(P.capCents) } },
    { feature: "Selling rate protection", ours: "A tier you reach keeps its rate for {{days}} days", vars: { days: PROTECTION_DAYS } },
    { feature: "Automatic tier upgrades", ours: "Unlocked the moment you reach a threshold, with no application" },
    { feature: "Combined Marketplace and Live sales qualification", ours: "Counted together toward your tier" },
    { feature: "Smart Checkout", ours: "Several Live wins paid together in one payment" },
    { feature: "Seller processing costs", ours: "Card processing is a separate line from the selling fee. Final terms are subject to compliance approval." },
  ] },
  { title: "Marketplace and shopping", rows: [
    { feature: "Buy Now", ours: "Included" }, { feature: "Make an Offer", ours: "Included" }, { feature: "Marketplace auctions", ours: "Included" },
    { feature: "Live auctions", ours: "Included" }, { feature: "Local pickup", ours: "On eligible listings" }, { feature: "Personalized storefronts", ours: "Included" },
    { feature: "Seller management tools", ours: "Seller Hub" }, { feature: "PB Store", ours: "PullBid Live's own trading card store" }, { feature: "PB Bazaar", ours: "PullBid Live's own general store" },
  ] },
  { title: "Trading and collection management", rows: [
    { feature: "PB Trade", ours: "Included" }, { feature: "Member-to-member trading", ours: "Included" }, { feature: "Personal Vault", ours: "Included" },
    { feature: "Collection management", ours: "Included" }, { feature: "Eligible Marketplace and Vault item exchanges", ours: "Coming soon", soon: true },
    { feature: "Trade acceptance and privacy protections", ours: "Both members must accept; your valuations stay private" },
  ] },
  { title: "Social and community experience", rows: [
    { feature: "Community Feed", ours: "Included" }, { feature: "Personal social profiles", ours: "Included" }, { feature: "Reels and short videos", ours: "Included" },
    { feature: "Stories", ours: "Included" }, { feature: "Followers and following", ours: "Included" }, { feature: "Posts, reactions and comments", ours: "Included" },
    { feature: "Reposting and sharing", ours: "Included" }, { feature: "Private messaging", ours: "Included" }, { feature: "Group conversations", ours: "Included" },
    { feature: "Community building", ours: "Included" }, { feature: "Socializing without purchasing or selling", ours: "Always welcome" },
  ] },
];

/** Why PullBid Live: a black-and-gold comparison against a generic "Traditional Selling Platform". `groups` limits it to some areas. */
export function PlatformComparison({ groups }: { groups?: readonly string[] }) {
  const shown = COMPARISON_GROUPS.filter((g) => !groups || groups.includes(g.title));
  return (
    <section aria-labelledby="why-pullbid" data-testid="platform-comparison" className="overflow-hidden rounded-2xl border border-gold/40 bg-black text-white">
      <header className="border-b border-gold/30 bg-linear-to-r from-gold/20 via-transparent to-gold/10 p-4 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold">{tx("Why PullBid Live")}</p>
        <h2 id="why-pullbid" className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{tx("One platform for selling, collecting and community")}</h2>
      </header>
      <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-4 border-b border-gold/20 px-6 py-3 text-xs font-bold uppercase tracking-wider md:grid">
        <span className="text-white/60">{tx("Feature")}</span><span className="text-gold">PullBid Live</span><span className="text-white/60">{tx("Traditional Selling Platform")}</span>
      </div>
      {shown.map((g) => (
        <div key={g.title}>
          <h3 className="border-b border-gold/20 bg-gold/10 px-4 py-2 text-sm font-bold text-gold sm:px-6">{tx(g.title)}</h3>
          <ul className="divide-y divide-white/10">
            {g.rows.map((r) => (
              <li key={r.feature} className="grid gap-1 px-4 py-3 text-sm sm:px-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)] md:gap-4">
                <span className="font-semibold">{tx(r.feature)}</span>
                <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-white/90">
                  {r.soon ? <Clock className="mt-0.5 h-4 w-4 text-white/60" aria-hidden="true" /> : <Check className="mt-0.5 h-4 w-4 text-gold" aria-hidden="true" />}
                  <span>{tx(r.ours, { ...r.vars, ...(r.tier ? { tier: tx(r.tier) } : {}) })}{r.soon && <span className="sr-only"> ({tx("not available yet")})</span>}</span>
                </span>
                <span className="text-white/60"><span className="md:hidden">{tx("Traditional Selling Platform")}: </span>{tx(VARIES)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="border-t border-gold/20 px-4 py-3 text-xs leading-relaxed text-white/60 sm:px-6">{tx("“Traditional Selling Platform” is a general label, not a particular company. Features and fees on other platforms vary, and many offer some of these. Items marked Coming soon are not available yet.")}</p>
    </section>
  );
}
