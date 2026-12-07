import type { ComponentType, ReactNode } from "react";
import { Crown, Headset, ShieldCheck, UserCog, UserX } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { formatHM, personHandle, personLabel, type DaySum, type Person } from "@/lib/staffTimesheet";

type Icon = ComponentType<{ className?: string }>;

/** One headline figure. `value` null means it could not be read and shows a dash, never a zero. */
export function TimeStat({ icon: IconEl, label, value, hint, testId }: { icon: Icon; label: string; value: string | null; hint?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="pb-panel grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-4">
      <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/30"><IconEl className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-muted-foreground">{label}</p>
        <p className="text-2xl font-black leading-tight tabular-nums">{value ?? "—"}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

const ROLE_STYLE: Record<string, { cls: string; icon: Icon; label: string }> = {
  owner: { cls: "bg-gold/15 text-gold ring-gold/40", icon: Crown, label: "Owner" },
  admin: { cls: "bg-primary/15 text-primary ring-primary/40", icon: ShieldCheck, label: "Admin" },
  moderator: { cls: "bg-highlight/15 text-highlight ring-highlight/40", icon: UserCog, label: "Moderator" },
  support: { cls: "bg-accent text-accent-foreground ring-border", icon: Headset, label: "Support" },
};
/** The account's current staff role from the role system. An account that no longer holds one is labelled as such. */
export function RoleBadge({ role }: { role: string | null | undefined }) {
  const r = role ? ROLE_STYLE[role] : undefined, IconEl = r?.icon ?? UserX;
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ring-1 ${r?.cls ?? "bg-muted text-muted-foreground ring-border"}`}><IconEl className="h-3.5 w-3.5" />{r?.label ?? "No staff role now"}</span>;
}

export type ClockState = "in" | "break" | "out";
const STATE: Record<ClockState, { label: string; dot: string; text: string }> = {
  in: { label: "Clocked in", dot: "bg-primary", text: "text-primary" },
  break: { label: "On break", dot: "bg-warning", text: "text-warning" },
  out: { label: "Clocked out", dot: "bg-muted-foreground/60", text: "text-muted-foreground" },
};
export const clockStateLabel = (s: ClockState) => STATE[s].label;
export function ClockStatus({ state }: { state: ClockState }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold ${STATE[state].text}`}><span aria-hidden="true" className={`h-2 w-2 rounded-full ${STATE[state].dot}`} />{STATE[state].label}</span>;
}

/** Picture, display name and @username for an account. */
export function PersonCell({ person, you = false, size = "sm" }: { person: Person; you?: boolean; size?: "sm" | "md" | "lg" }) {
  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
      <UserAvatar username={person.username} avatarUrl={person.avatar_url} size={size} noLink ariaLabel={personLabel(person)} className="shrink-0" />
      <div className="min-w-0">
        <p className={`truncate font-bold ${size === "lg" ? "text-xl font-black" : "text-sm"}`}>{personLabel(person)}{you && <span className="font-semibold text-muted-foreground"> (you)</span>}</p>
        {(person.name?.trim() || !person.username) && <p className="truncate text-xs text-muted-foreground">{personHandle(person)}</p>}
      </div>
    </div>
  );
}

export type Bar = { key: string; label: string; sub?: string; sum: DaySum };
/**
 * Bar chart of recorded hours. Every bar is a button: choosing one shows that day's breakdown underneath,
 * which works the same with a mouse, a finger or the keyboard.
 */
export function HoursBars({ bars, selected, onSelect, dense = false, label }: { bars: Bar[]; selected: string | null; onSelect: (key: string) => void; dense?: boolean; label: string }) {
  const top = Math.max(8 * 3600, ...bars.map((b) => b.sum.working));
  const lines = [1, 0.75, 0.5, 0.25];
  return (
    <div role="group" aria-label={label} className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-5 bottom-6">{lines.map((f) => (
        <div key={f} className="absolute inset-x-0 border-t border-border/50" style={{ bottom: `${f * 100}%` }}><span className="absolute -top-2 left-0 bg-card pr-1 text-[10px] text-muted-foreground">{Math.round((top * f) / 360) / 10} h</span></div>
      ))}</div>
      <div className={`relative grid h-48 items-end ${dense ? "gap-px pl-8 sm:gap-1" : "gap-1.5 pl-8 sm:gap-3"}`} style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
        {bars.map((b, i) => {
          const on = selected === b.key, pct = (b.sum.working / top) * 100;
          return (
            <button key={b.key} type="button" aria-pressed={on} onClick={() => onSelect(b.key)} title={`${b.sub ?? b.label}: ${formatHM(b.sum.working)}`}
              aria-label={`${b.sub ?? b.label}: ${b.sum.working ? formatHM(b.sum.working) : "no recorded hours"}`}
              className="group grid h-full min-w-0 grid-rows-[1.25rem_minmax(0,1fr)_1.5rem] rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <span className={`truncate text-center text-[10px] font-bold tabular-nums sm:text-xs ${b.sum.working ? "" : "text-muted-foreground"}`}>{dense ? "" : b.sum.working ? formatHM(b.sum.working) : "—"}</span>
              <span className="relative block"><span className={`absolute inset-x-0 bottom-0 block rounded-t-md transition-colors ${!b.sum.working ? "bg-muted" : on ? "bg-primary" : "bg-primary/55 group-hover:bg-primary/80"}`} style={{ height: b.sum.working ? `${Math.max(pct, 2)}%` : "2px" }} /></span>
              <span className={`mt-1 truncate text-center text-[10px] sm:text-xs ${on ? "font-bold text-primary" : "text-muted-foreground"}`}>{dense && bars.length > 14 && i % 5 !== 0 && !on ? "" : b.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** What was recorded for the chosen bar: clocked time, breaks, hours and shifts. */
export function BarBreakdown({ title, sum }: { title: string; sum: DaySum }) {
  return (
    <dl data-testid="bar-breakdown" className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-3 text-sm sm:grid-cols-5">
      <div className="col-span-2 sm:col-span-1"><dt className="text-xs text-muted-foreground">Selected</dt><dd className="font-bold">{title}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Hours</dt><dd className="font-black tabular-nums text-primary">{formatHM(sum.working)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Clocked</dt><dd className="font-bold tabular-nums">{formatHM(sum.clocked)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Breaks</dt><dd className="font-bold tabular-nums">{formatHM(sum.breaks)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Shifts started</dt><dd className="font-bold tabular-nums">{sum.shifts}</dd></div>
    </dl>
  );
}

/** Line of monthly totals. Points are buttons that choose a month. */
export function HoursTrend({ points, selected, onSelect, label }: { points: { key: string; label: string; value: number }[]; selected: string; onSelect: (key: string) => void; label: string }) {
  const top = Math.max(3600, ...points.map((p) => p.value)), n = points.length;
  const x = (i: number) => ((i + 0.5) / n) * 100, y = (v: number) => 100 - (v / top) * 86 - 4;
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  return (
    <div role="group" aria-label={label}>
      <div className="relative h-44">
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {[25, 50, 75].map((g) => <line key={g} x1="0" x2="100" y1={g} y2={g} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.5" />)}
          <polygon points={`${x(0)},100 ${line} ${x(n - 1)},100`} fill="var(--primary)" opacity="0.14" />
          <polyline points={line} fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((p, i) => { const on = p.key === selected; return (
          <button key={p.key} type="button" aria-pressed={on} onClick={() => onSelect(p.key)} aria-label={`${p.label}: ${p.value ? formatHM(p.value) : "no recorded hours"}`} title={`${p.label}: ${formatHM(p.value)}`}
            className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring" style={{ left: `${x(i)}%`, top: `${y(p.value)}%` }}>
            <span className={`block rounded-full ring-2 ring-card ${on ? "h-3.5 w-3.5 bg-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_30%,transparent)]" : "h-2.5 w-2.5 bg-primary/80"}`} />
            {on && <span className="absolute -top-5 whitespace-nowrap rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-black text-primary-foreground">{formatHM(p.value)}</span>}
          </button>
        ); })}
      </div>
      <div aria-hidden="true" className="mt-1 grid text-center text-[10px] text-muted-foreground sm:text-xs" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>{points.map((p) => <span key={p.key} className={p.key === selected ? "font-bold text-primary" : ""}>{p.label.slice(0, 3)}</span>)}</div>
    </div>
  );
}

export const emptyNote = (text: string) => <p role="status" className="mt-3 rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{text}</p>;
