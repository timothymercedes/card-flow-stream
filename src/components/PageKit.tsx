import { Link } from '@tanstack/react-router';
import type { ComponentType, CSSProperties, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

type IconType = ComponentType<{ className?: string }>;
export type PageTone = 'primary' | 'highlight' | 'live' | 'gold';

const TONE_VAR: Record<PageTone, string> = { primary: 'var(--primary)', highlight: 'var(--highlight)', live: 'var(--live)', gold: 'var(--gold)' };
const TONE_CHIP: Record<PageTone, string> = {
  primary: 'bg-primary/12 text-primary ring-primary/30', highlight: 'bg-highlight/12 text-highlight ring-highlight/30',
  live: 'bg-live/12 text-live ring-live/30', gold: 'bg-gold/12 text-gold ring-gold/30',
};

/** Round icon badge used beside page and section headings. */
export function IconBadge({ icon: Icon, tone = 'primary', size = 'md' }: { icon: IconType; tone?: PageTone; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-12 w-12 sm:h-14 sm:w-14' : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  const glyph = size === 'lg' ? 'h-6 w-6 sm:h-7 sm:w-7' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full ring-1 ${box} ${TONE_CHIP[tone]}`}><Icon className={glyph} /></span>;
}

/** One figure in a page header: a real number with its label, or a dash when it could not be read. */
export function HeroStat({ icon: Icon, value, label }: { icon?: IconType; value: number | string | null | undefined; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      {Icon && <Icon className="h-4 w-4 text-primary" />}
      <span className="font-black tabular-nums" aria-label={value == null ? `${label} unavailable` : undefined}>{value == null ? '—' : typeof value === 'number' ? value.toLocaleString() : value}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

/** Page header band. Each page chooses its own icon, accent, figures and actions. */
export function PageHero({ icon, tone = 'primary', eyebrow, title, subtitle, stats, actions, children, className = '' }: {
  icon?: IconType; tone?: PageTone; eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode;
  stats?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <header className={`pb-hero p-4 sm:p-6 ${className}`} style={{ '--pb-hero-tint': TONE_VAR[tone] } as CSSProperties}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          {icon && <IconBadge icon={icon} tone={tone} size="lg" />}
          <div className="min-w-0">
            {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{eyebrow}</p>}
            <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
      </div>
      {stats && <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border/60 pt-3">{stats}</div>}
      {children}
    </header>
  );
}

/** Heading row above a section: icon, title, subtitle and one aligned link or action. */
export function SectionHeading({ icon, tone = 'primary', title, subtitle, to, linkLabel = 'See all', action }: {
  icon?: IconType; tone?: PageTone; title: ReactNode; subtitle?: ReactNode; to?: string; linkLabel?: string; action?: ReactNode;
}) {
  return (
    <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && <IconBadge icon={icon} tone={tone} />}
        <div className="min-w-0">
          <h2 className="truncate text-lg font-black leading-tight tracking-tight sm:text-xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
        </div>
      </div>
      {action ?? (to && <Link to={to} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-bold text-primary hover:underline lg:min-h-0">{linkLabel} <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>)}
    </div>
  );
}

/** A separated surface with an optional small heading row. */
export function Panel({ title, action, children, className = '', padded = true }: {
  title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; padded?: boolean;
}) {
  return (
    <section className={`pb-panel min-w-0 ${className}`}>
      {title && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border/70 px-4 py-3">
          <h2 className="truncate text-sm font-bold">{title}</h2>
          {action}
        </div>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

/** Compact loading, empty and error message: never a tall blank box. */
export function EmptyPanel({ icon: Icon, tone = 'primary', title, children, actions, role, compact = false }: {
  icon?: IconType; tone?: PageTone | 'error'; title?: ReactNode; children?: ReactNode; actions?: ReactNode; role?: 'status' | 'alert'; compact?: boolean;
}) {
  const color = tone === 'error' ? 'text-destructive' : tone === 'live' ? 'text-live' : tone === 'highlight' ? 'text-highlight' : tone === 'gold' ? 'text-gold' : 'text-primary';
  return (
    <div role={role} className={`col-span-full flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 px-5 text-center ${compact ? 'py-5' : 'py-8'}`}>
      {Icon && <Icon className={`h-7 w-7 ${color}`} />}
      {title && <p className="text-sm font-bold">{title}</p>}
      {children && <div className={`max-w-md text-xs ${tone === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{children}</div>}
      {actions && <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Dashboard figure card. Shows a dash, never a made-up number, when the value is unknown. */
export function MetricCard({ icon: Icon, label, value, hint, tone = 'primary' }: {
  icon?: IconType; label: string; value: number | string | null | undefined; hint?: ReactNode; tone?: PageTone;
}) {
  return (
    <div className="pb-panel min-w-0 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
        {Icon && <IconBadge icon={Icon} tone={tone} size="sm" />}
      </div>
      <p className="mt-2 text-2xl font-black tabular-nums sm:text-3xl" aria-label={value == null ? `${label} unavailable` : undefined}>{value == null ? '—' : typeof value === 'number' ? value.toLocaleString() : value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** "3h ago" style time for cards; the exact time stays in the title for hover and screen readers. */
export function timeAgo(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: now - new Date(iso).getTime() > 31536e6 ? 'numeric' : undefined });
}
export function TimeAgo({ iso, className = 'text-xs text-muted-foreground' }: { iso: string; className?: string }) {
  return <time dateTime={iso} title={new Date(iso).toLocaleString()} className={className} suppressHydrationWarning>{timeAgo(iso)}</time>;
}

/** Post timestamps always include the calendar date and local clock time, also on touch screens. */
export function PostTime({ iso, className = 'text-xs text-muted-foreground' }: { iso: string; className?: string }) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return <span className={className}>—</span>;
  const label = date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <time dateTime={iso} title={date.toLocaleString()} className={className} suppressHydrationWarning>{label}</time>;
}

/** Page title with its own icon badge: drops into a page's existing header row without changing its controls. */
export function PageTitle({ icon, tone = 'primary', title, subtitle, children }: {
  icon?: IconType; tone?: PageTone; title: ReactNode; subtitle?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {icon && <IconBadge icon={icon} tone={tone} size="lg" />}
      <div className="min-w-0">
        <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
