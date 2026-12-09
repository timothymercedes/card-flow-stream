import { Link } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

type IconType = ComponentType<{ className?: string }>;

/** Shared grid for homepage product-style cards, so every product section lines up the same way. */
export const HOME_CARD_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4';

/**
 * One compact row of cards: swipes sideways on phones and tablets (no visible scrollbar) and becomes a
 * single line of five on computers, so a Home section never grows into several rows.
 */
export const HOME_ROW = 'no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1 *:w-40 *:shrink-0 *:snap-start sm:*:w-44 lg:grid lg:grid-cols-5 lg:gap-4 lg:overflow-visible lg:pb-0 lg:*:w-auto lg:[&>*:nth-child(n+6)]:hidden';

/** The same single row for wider cards (live previews): four across on computers. */
export const HOME_ROW_WIDE = 'no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1 *:w-60 *:shrink-0 *:snap-start sm:*:w-64 lg:grid lg:grid-cols-4 lg:gap-4 lg:overflow-visible lg:pb-0 lg:*:w-auto lg:[&>*:nth-child(n+5)]:hidden';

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
            {action ?? (to && (
              <Link to={to} {...(search ? { search: search as never } : {})} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10">
                {seeAllLabel} <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ))}
          </div>
        )}
        {children}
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
