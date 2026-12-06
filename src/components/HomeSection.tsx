import { Link } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

type IconType = ComponentType<{ className?: string }>;

/** Shared grid for homepage product-style cards, so every product section lines up the same way. */
export const HOME_CARD_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4';

/**
 * One homepage section: a full-width band with a divider on top, a centred container and an aligned
 * heading row (icon, title, subtitle, See all). Bands alternate charcoal shades on their own.
 */
export function HomeSection({ title, subtitle, to, show = true, icon: Icon, accent = 'primary', action, dataTour, children }: {
  title: string; subtitle?: string; to?: string; show?: boolean; icon?: IconType;
  accent?: 'primary' | 'highlight' | 'live'; action?: ReactNode; dataTour?: string; children: ReactNode;
}) {
  const chip = accent === 'highlight' ? 'bg-highlight/10 text-highlight ring-highlight/25'
    : accent === 'live' ? 'bg-live/10 text-live ring-live/25' : 'bg-primary/10 text-primary ring-primary/25';
  return (
    <section className="home-band" data-tour={dataTour}>
      <div className="mx-auto w-full max-w-7xl px-4 py-8 lg:px-6 lg:py-10">
        {show && (
          <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              {Icon && <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${chip}`}><Icon className="h-5 w-5" /></span>}
              <div className="min-w-0">
                <h2 className="text-xl font-black leading-tight tracking-tight lg:text-2xl">{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
              </div>
            </div>
            {action ?? (to && (
              <Link to={to} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10">
                See all <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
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
    <div role={role} className={`col-span-full flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/40 px-6 py-8 text-center text-sm ${tone === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>
      {Icon && <Icon className="h-6 w-6" />}
      <div>{children}</div>
    </div>
  );
}
