import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Clapperboard, Lock, Radio, ShoppingBag, Store, TrendingUp, Users } from "lucide-react";
import { StorageImage } from "@/components/StorageMedia";
import { brandHeaderLogo, BRAND_HEADER_LOGO_SIZE } from "@/lib/brand";
import { tx } from "@/lib/phase2Text";

/** The eight areas. Names and texts are English sentences translated at render. */
export const ECOSYSTEM_AREAS = [
  { key: "shop", to: "/market", icon: ShoppingBag, name: "SHOP", text: "Marketplace, PB Store and PB Bazaar." },
  { key: "sell", to: "/seller-tiers", icon: Store, name: "SELL", text: "Personalized storefronts and selling tools." },
  { key: "live", to: "/live", icon: Radio, name: "GO LIVE", text: "Live auctions and entertainment." },
  { key: "trade", to: "/trades", icon: ArrowLeftRight, name: "TRADE", text: "Member-to-member item exchanges." },
  { key: "vault", to: "/vault", icon: Lock, name: "VAULT", text: "Personal collection management." },
  { key: "social", to: "/feed", icon: Clapperboard, name: "SOCIALIZE", text: "Reels, Stories, posts and conversations." },
  { key: "connect", to: "/communities", icon: Users, name: "CONNECT", text: "Friends, followers and communities." },
  { key: "grow", to: "/info/$slug", icon: TrendingUp, name: "GROW", text: "Audience building and business opportunities." },
] as const;

function Area({ a, className = "" }: { a: (typeof ECOSYSTEM_AREAS)[number]; className?: string }) {
  const body = <><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-gold-foreground"><a.icon className="h-5 w-5" aria-hidden="true" /></span>
    <span className="min-w-0"><span className="block text-sm font-black tracking-wider text-gold">{tx(a.name)}</span><span className="block text-xs leading-snug text-white/75">{tx(a.text)}</span></span></>;
  const cls = `grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-gold/40 bg-black/80 p-3 text-left transition-colors hover:border-gold focus-visible:border-gold ${className}`;
  return a.to === "/info/$slug" ? <Link to="/info/$slug" params={{ slug: "become-a-seller" }} className={cls}>{body}</Link> : <Link to={a.to} className={cls}>{body}</Link>;
}

/** MORE THAN A MARKETPLACE: the eight connected areas of PullBid Live around the official logo. A ring on wide screens, a list on phones. */
export function EcosystemDiagram({ compact }: { compact?: boolean }) {
  const logo = <StorageImage src={brandHeaderLogo} alt="PullBid Live" {...BRAND_HEADER_LOGO_SIZE} loading="lazy" className="h-full w-full object-contain" />;
  return (
    <section aria-labelledby="ecosystem-title" data-testid="ecosystem-diagram" className="overflow-hidden rounded-2xl border border-gold/40 bg-black p-4 text-white sm:p-8">
      <header className="mx-auto max-w-2xl text-center">
        <h2 id="ecosystem-title" className="text-2xl font-black tracking-[0.08em] text-gold sm:text-4xl">{tx("MORE THAN A MARKETPLACE")}</h2>
        <p className="mt-2 text-base font-semibold sm:text-lg">{tx("Your Marketplace. Your Community. Your Opportunity.")}</p>
        <p className="text-sm font-semibold text-gold">{tx("Where we all connect.")}</p>
      </header>
      {/* Wide screens: a ring of eight areas joined to the logo. */}
      <div className={`relative mx-auto mt-8 hidden aspect-[16/10] w-full ${compact ? "max-w-4xl" : "max-w-5xl"} lg:block`}>
        <svg viewBox="0 0 160 100" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <ellipse cx="80" cy="50" rx="58" ry="36" fill="none" stroke="var(--gold)" strokeOpacity="0.35" strokeWidth="0.3" strokeDasharray="1.5 1.5" />
          {ECOSYSTEM_AREAS.map((a, i) => { const t = (i / ECOSYSTEM_AREAS.length) * Math.PI * 2 - Math.PI / 2; return <line key={a.key} x1="80" y1="50" x2={80 + Math.cos(t) * 58} y2={50 + Math.sin(t) * 36} stroke="var(--gold)" strokeOpacity="0.5" strokeWidth="0.3" />; })}
        </svg>
        <div className="absolute left-1/2 top-1/2 h-[30%] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-gold bg-black p-1 aspect-square">{logo}</div>
        {ECOSYSTEM_AREAS.map((a, i) => {
          const t = (i / ECOSYSTEM_AREAS.length) * Math.PI * 2 - Math.PI / 2;
          return <div key={a.key} className="absolute w-[24%] -translate-x-1/2 -translate-y-1/2" style={{ left: `${50 + Math.cos(t) * 36.25}%`, top: `${50 + Math.sin(t) * 36}%` }}><Area a={a} /></div>;
        })}
      </div>
      {/* Phones and tablets: the logo, then the same eight areas as a joined list. */}
      <div className="mt-6 lg:hidden">
        <div className="mx-auto h-24 w-24 overflow-hidden rounded-2xl border border-gold bg-black p-1">{logo}</div>
        <span aria-hidden="true" className="mx-auto block h-5 w-px bg-gold/50" />
        <ul className="grid gap-2 border-t border-gold/40 pt-4 sm:grid-cols-2">{ECOSYSTEM_AREAS.map((a) => <li key={a.key}><Area a={a} className="h-full" /></li>)}</ul>
      </div>
      <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-white/80">{tx("Everyone is welcome. You can enjoy PullBid Live, follow people, watch shows and join the conversation without ever buying or selling anything.")}</p>
    </section>
  );
}
