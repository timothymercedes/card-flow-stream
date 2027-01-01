import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { StorageImage } from "@/components/StorageMedia";
import { brandHeaderLogo, BRAND_HEADER_LOGO_SIZE } from "@/lib/brand";
import { tx } from "@/lib/phase2Text";
import { SOCIAL_LABEL, copyrightLine, type FooterLink, type SiteContent } from "@/lib/siteContent";
import { useSiteContent } from "./useSiteContent";

/** One footer destination: a page of this website, or an outside address that opens in a new tab. In the editor's preview links do nothing. */
export function SiteLink({ link, preview, className }: { link: Pick<FooterLink, "to" | "label">; preview?: boolean; className?: string }) {
  const label = tx(link.label);
  if (preview) return <span className={className}>{label}</span>;
  if (link.to.startsWith("/")) return <Link to={link.to as never} className={className}>{label}</Link>;
  const outside = link.to.startsWith("https://");
  return <a href={link.to} {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={className}>{label}{outside && <ExternalLink className="ml-1 inline h-3 w-3" aria-hidden="true" />}</a>;
}

/**
 * The company footer on every public page: brand, the Owner's link sections, official social accounts and copyright.
 * It sizes itself to the space it is given (not the window), so the editor can show it as a phone, tablet or computer.
 */
export function SiteFooter({ content, preview }: { content?: SiteContent; preview?: boolean }) {
  const published = useSiteContent(), c = content ?? published;
  const columns = c.footer.columns.filter((col) => col.show && col.links.some((l) => l.show));
  // 44px touch targets on every footer link.
  const linkCls = "inline-flex min-h-11 items-center text-sm text-foreground/80 underline-offset-4 hover:text-gold hover:underline focus-visible:text-gold";
  return (
    <footer data-testid="site-footer" className="@container border-t border-gold/25 bg-card/40 text-foreground">
      <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 @3xl:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] @3xl:px-6 @3xl:py-10">
        <div className="min-w-0 space-y-3">
          {c.brand.logoUrl
            ? <img src={c.brand.logoUrl} alt="PullBid Live" loading="lazy" className="h-14 w-auto max-w-[12rem] object-contain" />
            : <StorageImage src={brandHeaderLogo} alt="PullBid Live" {...BRAND_HEADER_LOGO_SIZE} loading="lazy" className="h-14 w-auto object-contain" />}
          {c.brand.description.split(/\n{2,}/).map((para) => <p key={para} className="text-sm leading-relaxed text-muted-foreground">{tx(para)}</p>)}
          <p className="text-sm font-semibold text-gold">{tx(c.brand.slogan)}</p>
          {c.brand.tagline && <p className="text-xs uppercase tracking-wider text-muted-foreground">{tx(c.brand.tagline)}</p>}
        </div>
        <nav aria-label={tx("Company and help links")} className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-8 @xl:grid-cols-3 @5xl:grid-cols-5">
          {columns.map((col) => (
            <div key={col.key} className="min-w-0">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gold">{tx(col.title)}</h2>
              <ul className="mt-2">
                {col.links.filter((l) => l.show).map((l) => <li key={l.key}><SiteLink link={l} {...(preview ? { preview } : {})} className={linkCls} /></li>)}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      {c.footer.connectShow && c.social.length > 0 && (
        <div className="border-t border-border/70">
          <div className="mx-auto grid w-full max-w-7xl gap-3 px-4 py-5 @3xl:grid-cols-[minmax(0,1fr)_auto] @3xl:items-center @3xl:px-6" data-testid="site-footer-social">
            <div className="min-w-0"><h2 className="text-sm font-bold text-gold">{tx(c.footer.connectTitle)}</h2>{c.footer.connectText && <p className="mt-1 text-sm text-muted-foreground">{tx(c.footer.connectText)}</p>}</div>
            <ul className="flex flex-wrap gap-2">
              {c.social.map((s) => <li key={s.platform}>{preview
                ? <span className="inline-flex min-h-11 items-center rounded-full border border-gold/40 px-4 text-sm font-semibold">{SOCIAL_LABEL[s.platform]}</span>
                : <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full border border-gold/40 px-4 text-sm font-semibold hover:bg-gold/10">{SOCIAL_LABEL[s.platform]}</a>}</li>)}
            </ul>
          </div>
        </div>
      )}
      <div className="border-t border-border/70 px-4 py-4 text-center text-xs text-muted-foreground">
        <p>{copyrightLine(tx(c.footer.copyright), new Date().getFullYear())}</p>
      </div>
    </footer>
  );
}
