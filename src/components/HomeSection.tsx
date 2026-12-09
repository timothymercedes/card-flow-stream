import { Link } from '@tanstack/react-router';
import { createContext, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';

type IconType = ComponentType<{ className?: string }>;

/** Shared grid for homepage product-style cards, so every product section lines up the same way. */
export const HOME_CARD_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4';

/**
 * A Home rail: one line of cards that scrolls sideways inside its section on every screen size (swipe on
 * phones, trackpad or the arrow buttons standing on either side of the row on computers). It never wraps into more rows and never
 * widens the page. HomeSection finds it by the home-rail marker and shows the arrows when there is more.
 */
export const HOME_RAIL = 'home-rail no-scrollbar flex snap-x gap-3 overflow-x-auto overscroll-x-contain pb-1 *:shrink-0 *:snap-start lg:gap-4';

/** A rail of product-style cards. */
export const HOME_ROW = `${HOME_RAIL} *:w-48 sm:*:w-52 lg:*:w-60`;

/** A rail of wider cards (live previews). */
export const HOME_ROW_WIDE = `${HOME_RAIL} *:w-72 sm:*:w-80 lg:*:w-[22rem]`;

/** A rail of compact posts and announcements. */
export const HOME_ROW_POST = `${HOME_RAIL} home-rich-rail items-stretch *:w-[94%] sm:*:w-[32rem] lg:*:w-[35rem]`;

/** Width of one compact announcement placed in a mixed rail (Trending). */
export const HOME_POST_WIDTH = 'home-rich-entry w-[94%] sm:w-[32rem] lg:w-[35rem]';
/** Width of one product card placed in a mixed rail. */
export const HOME_CARD_WIDTH = 'w-48 sm:w-52 lg:w-60';

type RailEndInfo = { to: string; search?: Record<string, unknown>; label: string };
const RailEndContext = createContext<RailEndInfo | null>(null);

/**
 * The last card of a Home rail: opens the section's own page ("View All Stories", "Explore Marketplace"…).
 * It reads its destination from the section it sits in and renders nothing anywhere else, so shared rails
 * (stories on a profile) stay unchanged. It is never counted as content.
 */
export function RailEnd({ className = '' }: { className?: string }) {
  const end = useContext(RailEndContext);
  if (!end) return null;
  return (
    <Link to={end.to} {...(end.search ? { search: end.search as never } : {})} data-testid="rail-view-all"
      className={`home-card flex min-h-24 flex-col items-center justify-center gap-2 self-stretch p-4 text-center text-sm font-bold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10 ${className}`}>
      <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/30"><ArrowRight className="h-5 w-5" /></span>
      <span>{end.label}</span>
    </Link>
  );
}

type Edges = { left: boolean; right: boolean };
const NO_EDGES: Edges = { left: false, right: false };

/** Watches the rail inside one section and says whether more content waits to its left or right. */
function useRailEdges(root: RefObject<HTMLDivElement | null>) {
  const [edges, setEdges] = useState<Edges>(NO_EDGES);
  const rail = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const r = rail.current;
      const next = r ? { left: r.scrollLeft > 4, right: r.scrollLeft + r.clientWidth < r.scrollWidth - 4 } : NO_EDGES;
      setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    const attach = () => {
      const found = el.querySelector<HTMLElement>('.home-rail');
      if (found !== rail.current) {
        rail.current?.removeEventListener('scroll', measure);
        rail.current = found;
        found?.addEventListener('scroll', measure, { passive: true });
      }
      measure();
    };
    const mo = new MutationObserver(attach);
    mo.observe(el, { childList: true, subtree: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    attach();
    return () => { mo.disconnect(); ro.disconnect(); rail.current?.removeEventListener('scroll', measure); rail.current = null; };
  }, [root]);
  const move = (dir: 1 | -1) => {
    const r = rail.current;
    if (!r) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    r.scrollBy({ left: dir * Math.max(200, r.clientWidth * 0.8), behavior: calm ? 'auto' : 'smooth' });
  };
  return { edges, move };
}

/**
 * One homepage section: a full-width band with a divider on top, a centred container and an aligned
 * heading row (icon, title, subtitle, See all). Bands alternate charcoal shades on their own.
 */
export function HomeSection({ title, subtitle, to, show = true, icon: Icon, accent = 'primary', action, dataTour, id, collapsed = false, shade, seeAllLabel = 'See all', endLabel, compact = false, search, children }: {
  title: string; subtitle?: string; to?: string; show?: boolean; icon?: IconType;
  accent?: 'primary' | 'highlight' | 'live'; action?: ReactNode; dataTour?: string; children: ReactNode;
  /** Anchor for in-page links. */
  id?: string;
  /** An empty section stays mounted (so it can come back when content arrives) but takes no space. */
  collapsed?: boolean;
  /** Set by pages that hide or reorder bands, so the two shades still alternate among the bands on screen. */
  shade?: boolean;
  seeAllLabel?: string;
  /** Wording of the View All card after the last entry of the rail. */
  endLabel?: string;
  /** Opens the See all page already filtered (for example Trending). */
  search?: Record<string, unknown>;
  /** A slim band for a single short row, such as Stories. */
  compact?: boolean;
}) {
  const chip = accent === 'highlight' ? 'bg-highlight/10 text-highlight ring-highlight/25'
    : accent === 'live' ? 'bg-live/10 text-live ring-live/25' : 'bg-primary/10 text-primary ring-primary/25';
  const bodyRef = useRef<HTMLDivElement>(null);
  const { edges, move } = useRailEdges(bodyRef);
  const arrow = 'hidden h-11 w-11 shrink-0 items-center justify-center rounded-full border border-primary/50 bg-card text-primary shadow-md transition-colors hover:border-primary hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary disabled:invisible md:inline-flex';
  const more = edges.left || edges.right;
  return (
    <section id={id} className={`home-band scroll-mt-4 ${collapsed ? 'hidden' : ''}`} data-tour={dataTour} style={shade === undefined ? undefined : { background: shade ? 'var(--surface-1)' : 'var(--background)' }}>
      <div className={`mx-auto w-full max-w-7xl px-4 lg:px-6 ${compact ? 'py-4' : 'py-5 lg:py-6'}`}>
        {show && (
          <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 ${compact ? 'mb-2' : 'mb-3 border-b border-border/60 pb-2'}`}>
            <div className="flex min-w-0 items-center gap-3">
              {Icon && <span aria-hidden="true" className={`flex ${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 items-center justify-center rounded-xl ring-1 ${chip}`}><Icon className="h-5 w-5" /></span>}
              <div className="min-w-0">
                <h2 className={`font-black leading-tight tracking-tight ${compact ? 'text-lg' : 'text-xl lg:text-2xl'}`}>{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {action ?? (to && (
                <Link to={to} {...(search ? { search: search as never } : {})} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10">
                  {seeAllLabel} <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
        {/* The arrows stand still beside the row, outside the cards; the row scrolls between them. Phones swipe. */}
        <div className="flex items-center md:gap-3" data-testid="rail-frame">
          {more && <button type="button" className={arrow} disabled={!edges.left} onClick={() => move(-1)} aria-label={`Scroll ${title} left`} data-testid="rail-prev"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></button>}
          <div ref={bodyRef} className="min-w-0 flex-1"><RailEndContext.Provider value={to && endLabel ? { to, label: endLabel, ...(search ? { search } : {}) } : null}>{children}</RailEndContext.Provider></div>
          {more && <button type="button" className={arrow} disabled={!edges.right} onClick={() => move(1)} aria-label={`Scroll ${title} right`} data-testid="rail-next"><ChevronRight className="h-6 w-6" aria-hidden="true" /></button>}
        </div>
      </div>
    </section>
  );
}

/** Loading, empty, unavailable and error messages share one centred panel instead of loose text. */
export function HomeNote({ icon: Icon, tone = 'muted', role, children }: {
  icon?: IconType; tone?: 'muted' | 'error'; role?: 'status' | 'alert'; children: ReactNode;
}) {
  return (
    <div role={role} className={`col-span-full flex min-h-20 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 px-6 py-4 text-center text-sm ${tone === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>
      {Icon && <Icon className="h-6 w-6" />}
      <div>{children}</div>
    </div>
  );
}
