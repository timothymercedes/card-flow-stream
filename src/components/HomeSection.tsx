import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type IconType = ComponentType<{ className?: string }>;

/** Shared grid for homepage product-style cards, so every product section lines up the same way. */
export const HOME_CARD_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4';

/**
 * A Home rail: one line of cards that scrolls sideways inside its section on every screen size (swipe on
 * phones, trackpad or the section's arrow buttons on computers). It never wraps into more rows and never
 * widens the page. HomeSection finds it by the home-rail marker and shows the arrows when there is more.
 */
export const HOME_RAIL = 'home-rail no-scrollbar flex snap-x gap-3 overflow-x-auto overscroll-x-contain pb-1 *:shrink-0 *:snap-start lg:gap-4';

/** A rail of product-style cards. */
export const HOME_ROW = `${HOME_RAIL} *:w-40 sm:*:w-44 lg:*:w-48`;

/** A rail of wider cards (live previews). */
export const HOME_ROW_WIDE = `${HOME_RAIL} *:w-60 sm:*:w-64 lg:*:w-72`;

/** A rail of compact posts and announcements. */
export const HOME_ROW_POST = `${HOME_RAIL} items-start *:w-72 sm:*:w-80`;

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
export function HomeSection({ title, subtitle, to, show = true, icon: Icon, accent = 'primary', action, dataTour, id, collapsed = false, shade, seeAllLabel = 'See all', compact = false, search, children }: {
  title: string; subtitle?: string; to?: string; show?: boolean; icon?: IconType;
  accent?: 'primary' | 'highlight' | 'live'; action?: ReactNode; dataTour?: string; children: ReactNode;
  /** Anchor for in-page links. */
  id?: string;
  /** An empty section stays mounted (so it can come back when content arrives) but takes no space. */
  collapsed?: boolean;
  /** Set by pages that hide or reorder bands, so the two shades still alternate among the bands on screen. */
  shade?: boolean;
  seeAllLabel?: string;
  /** Opens the See all page already filtered (for example Trending). */
  search?: Record<string, unknown>;
  /** A slim band for a single short row, such as Stories. */
  compact?: boolean;
}) {
  const chip = accent === 'highlight' ? 'bg-highlight/10 text-highlight ring-highlight/25'
    : accent === 'live' ? 'bg-live/10 text-live ring-live/25' : 'bg-primary/10 text-primary ring-primary/25';
  const bodyRef = useRef<HTMLDivElement>(null);
  const { edges, move } = useRailEdges(bodyRef);
  const arrow = 'hidden h-8 w-8 items-center justify-center rounded-full border border-border text-primary transition-colors hover:border-primary/60 hover:bg-primary/10 disabled:opacity-35 disabled:hover:bg-transparent md:inline-flex';
  return (
    <section id={id} className={`home-band scroll-mt-4 ${collapsed ? 'hidden' : ''}`} data-tour={dataTour} style={shade === undefined ? undefined : { background: shade ? 'var(--surface-1)' : 'var(--background)' }}>
      <div className={`mx-auto w-full max-w-7xl px-4 lg:px-6 ${compact ? 'py-4' : 'py-6 lg:py-7'}`}>
        {show && (
          <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 ${compact ? 'mb-3' : 'mb-4 border-b border-border/60 pb-3'}`}>
            <div className="flex min-w-0 items-center gap-3">
              {Icon && <span aria-hidden="true" className={`flex ${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 items-center justify-center rounded-xl ring-1 ${chip}`}><Icon className="h-5 w-5" /></span>}
              <div className="min-w-0">
                <h2 className={`font-black leading-tight tracking-tight ${compact ? 'text-lg' : 'text-xl lg:text-2xl'}`}>{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {(edges.left || edges.right) && (
                <>
                  <button type="button" className={arrow} disabled={!edges.left} onClick={() => move(-1)} aria-label={`Scroll ${title} left`} data-testid="rail-prev"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" className={arrow} disabled={!edges.right} onClick={() => move(1)} aria-label={`Scroll ${title} right`} data-testid="rail-next"><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
                </>
              )}
              {action ?? (to && (
                <Link to={to} {...(search ? { search: search as never } : {})} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10">
                  {seeAllLabel} <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
        <div ref={bodyRef} className="min-w-0">{children}</div>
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
