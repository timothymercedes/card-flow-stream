import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Globe2, Instagram, Megaphone, Radio, Star, Youtube } from "lucide-react";
import { UpcomingShowsSection } from "@/components/UpcomingShowsSection";
import { getListingPriceDisplay, type ListingLike } from "@/lib/listingDisplay";
import { featuredStoreListings, storefrontSocialUrl } from "@/lib/storefrontPresentation";
import { STORE_SECTION_LABEL, visibleSections, type StoreLook, type StoreSectionKey } from "@/lib/storeAppearance";
import { tx } from "@/lib/phase2Text";

type Item = ListingLike & { id: string; title: string; image_url?: string | null; sold_count?: number | null };
type Review = { id: string; rating?: number | null; comment?: string | null; created_at?: string | null };
type Sold = { id: string; title: string; item_image_url?: string | null; created_at?: string | null };

function Product({ l }: { l: Item }) {
  return (
    <Link to="/market/$id" params={{ id: l.id }} className="store-product block min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <span className="block aspect-square w-full bg-muted">{l.image_url && <StorageImage src={l.image_url} alt={l.title} loading="lazy" className="h-full w-full object-contain" />}</span>
      <span className="line-clamp-2 block px-3 pt-2 text-sm font-semibold">{l.title}</span>
      <span className="block px-3 pb-3 text-sm font-semibold text-primary">{getListingPriceDisplay(l).label}</span>
    </Link>
  );
}
function Head({ k, children }: { k: StoreSectionKey; children?: React.ReactNode }) {
  return <div className="store-section-head"><h2>{tx(STORE_SECTION_LABEL[k])}</h2>{children}</div>;
}

/**
 * The store's optional sections, in the owner's order. A section with nothing to show is left out for shoppers;
 * hiding a section never removes what it shows, and the Shop, Reviews and About tabs below always remain.
 */
export function StorefrontSections({ look, listings, featuredIds, reviews, sold, bio, social, sellerId, liveStreamId, username, editing = false }: {
  look: StoreLook; listings: Item[]; featuredIds: string[]; reviews: Review[]; sold: Sold[]; bio: string | null; social: Record<string, string>;
  sellerId: string; liveStreamId: string | null; username: string; editing?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const featured = featuredStoreListings(listings, featuredIds);
  const popular = listings.filter(l => (l.sold_count ?? 0) > 0).sort((a, b) => (b.sold_count ?? 0) - (a.sold_count ?? 0)).slice(0, 10);
  const collections = look.collections.map(c => ({ ...c, products: c.items.flatMap(id => { const l = listings.find(x => x.id === id); return l ? [l] : []; }) })).filter(c => c.products.length > 0 || editing);
  const links = Object.entries(social).flatMap(([k, v]) => { const href = storefrontSocialUrl(k, v); return href ? [{ k, href }] : []; });
  const empty = (k: StoreSectionKey, hint: string) => editing ? <section key={k} data-store-section={k} className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground"><Head k={k} />{tx(hint)}</section> : null;

  const render = (k: StoreSectionKey) => {
    switch (k) {
      case "welcome": return look.welcome ? <section key={k} data-store-section={k} className="store-welcome"><p className="text-xl font-bold sm:text-2xl">{look.welcome}</p></section> : empty(k, "Add a welcome message to greet shoppers.");
      case "announcement": return look.announcement ? <section key={k} data-store-section={k} role="note" className="flex items-start gap-3 rounded-lg border border-border bg-card p-3 text-sm font-semibold"><Megaphone className="mt-0.5 size-4 shrink-0 text-primary" /><span className="min-w-0 break-words">{look.announcement}</span></section> : empty(k, "Add an announcement, such as a sale or shipping note.");
      case "featured": return featured.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="store-rail">{featured.map(l => <Product key={l.id} l={l} />)}</div></section> : empty(k, "Choose up to six listings to feature.");
      case "collections": return collections.length ? <section key={k} data-store-section={k}><Head k={k} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{collections.map(c => { const cover = c.products.find(p => p.id === c.cover) ?? c.products[0]; return (
          <button key={c.id} type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="store-product min-w-0 overflow-hidden rounded-lg border border-border bg-card text-left">
            <span className="block aspect-[4/3] w-full bg-muted">{cover?.image_url && <StorageImage src={cover.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
            <span className="block truncate px-3 pt-2 text-sm font-bold">{c.name}</span><span className="block px-3 pb-3 text-xs text-muted-foreground">{tx("{{count}} items", { count: c.products.length })}</span>
          </button>); })}</div>
        {collections.filter(c => c.id === open).map(c => <div key={c.id} className="mt-3"><p className="mb-2 text-sm font-bold">{c.name}</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{c.products.map(l => <Product key={l.id} l={l} />)}</div></div>)}
      </section> : empty(k, "Create a collection to group your listings.");
      case "recent": return listings.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="store-rail">{listings.slice(0, 10).map(l => <Product key={l.id} l={l} />)}</div></section> : empty(k, "Your newest listings appear here.");
      case "popular": return popular.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="store-rail">{popular.map(l => <Product key={l.id} l={l} />)}</div></section> : empty(k, "Listings with sales appear here.");
      case "live": return liveStreamId ? <section key={k} data-store-section={k}><Link to="/live/$id" params={{ id: liveStreamId }} className="store-cta flex items-center justify-between gap-3 rounded-lg bg-live px-4 py-3 font-bold text-live-foreground"><span className="inline-flex min-w-0 items-center gap-2"><Radio className="size-4 shrink-0 animate-pulse" /><span className="truncate">@{username} {tx("is live now")}</span></span><span className="shrink-0 text-sm">{tx("Join")} →</span></Link></section> : empty(k, "Shown while you are live.");
      case "upcoming": return <section key={k} data-store-section={k}><Head k={k} /><UpcomingShowsSection sellerId={sellerId} /></section>;
      case "sold": return sold.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="store-rail">{sold.slice(0, 10).map(o => <div key={o.id} className="store-product min-w-0 overflow-hidden rounded-lg border border-border bg-card"><span className="block aspect-square w-full bg-muted">{o.item_image_url && <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" loading="lazy" className="h-full w-full object-contain" />}</span><span className="line-clamp-2 block p-3 text-sm font-semibold">{o.title}</span></div>)}</div></section> : empty(k, "Only you can see your sold items for now; shoppers do not see this section yet.");
      case "reviews": { const shown = reviews.filter(r => r.comment).slice(0, 3); return shown.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="grid gap-3 sm:grid-cols-3">{shown.map(r => <figure key={r.id} className="store-product rounded-lg border border-border bg-card p-3"><span className="inline-flex" aria-label={tx("{{n}} out of 5", { n: Math.round(r.rating ?? 0) })}>{[1, 2, 3, 4, 5].map(i => <Star key={i} className={`size-3.5 ${i <= Math.round(r.rating ?? 0) ? "fill-primary text-primary" : "text-muted-foreground/40"}`} />)}</span><blockquote className="mt-1 line-clamp-4 text-sm">{r.comment}</blockquote></figure>)}</div></section> : empty(k, "Reviews with comments appear here."); }
      case "about": return bio ? <section key={k} data-store-section={k}><Head k={k} /><p className="store-about-text whitespace-pre-wrap text-sm">{bio}</p></section> : empty(k, "Add a store description.");
      case "social": return links.length ? <section key={k} data-store-section={k}><Head k={k} /><div className="store-social flex flex-wrap gap-2 text-xs">{links.map(({ k: p, href }) => { const Icon = p === "instagram" ? Instagram : p === "youtube" ? Youtube : Globe2; return <a key={p} href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-muted px-3 font-semibold capitalize hover:bg-muted/70"><Icon className="size-3.5" />{p}</a>; })}</div></section> : empty(k, "Add your social links.");
    }
  };
  const out = visibleSections(look).map(render).filter(Boolean);
  return out.length ? <div className="store-sections">{out}</div> : null;
}
