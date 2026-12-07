import { Award } from "lucide-react";
import { useLifetimeHours } from "@/hooks/useStaffHours";
import { activeSeconds, easternDateTime, formatHM, idlePercent } from "@/lib/staffTimesheet";
import { RoleBadge } from "./TimeDashboardParts";

const roleName = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });

/**
 * Lifetime contribution from recorded clock time only. Earlier account activity is listed separately and
 * labelled as not hours, because nothing before the time clock says how long anyone worked.
 */
export function LifetimeHoursCard({ staffId, you, weekWorking, monthWorking }: { staffId: string | null; you: boolean; weekWorking: number | null; monthWorking: number | null }) {
  const q = useLifetimeHours(staffId);
  const d = q.data, life = d?.lifetime ?? null, who = you ? "you" : "this person";
  return (
    <section aria-labelledby="lifetime-hours" data-testid="lifetime-hours" className="pb-panel min-w-0 p-4 sm:p-5">
      <div className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
        <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/30"><Award className="h-4 w-4" /></span>
        <div className="min-w-0"><h2 id="lifetime-hours" className="truncate text-base font-black sm:text-lg">Lifetime contribution</h2>
          <p className="text-xs text-muted-foreground">Verified hours come only from the time clock: clocked time minus breaks.</p></div>
      </div>
      {q.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p>
        : q.isError || d?.error ? <p role="alert" className="text-sm text-destructive">{d?.error ?? "The lifetime report could not be loaded."} <button type="button" className="font-bold underline" onClick={() => void q.refetch()}>Try again</button></p>
        : !d?.installed || !life ? <p role="status" className="text-sm text-muted-foreground">Timesheets are not switched on yet.</p>
        : <>
          <dl className="grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Total verified hours</dt><dd data-testid="lifetime-total" className="text-lg font-black tabular-nums text-primary">{formatHM(life.total.working)}</dd><dd className="text-xs text-muted-foreground">{life.shifts} {life.shifts === 1 ? "shift" : "shifts"}</dd></div>
            <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">{life.sinceRole ? `Since becoming ${roleName(life.sinceRole.role)}` : "Since role assignment"}</dt><dd className="text-lg font-black tabular-nums">{life.sinceRole ? formatHM(life.sinceRole.working) : "—"}</dd><dd className="text-xs text-muted-foreground">{life.sinceRole ? longDate(life.sinceRole.assigned_at) : d.rolesUnavailable ? "Role date could not be read" : "No staff role"}</dd></div>
            <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Earliest verified record</dt><dd data-testid="lifetime-earliest" className="font-bold">{life.earliest ? easternDateTime(life.earliest) : "None yet"}</dd></div>
            <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">This week</dt><dd className="text-lg font-black tabular-nums">{weekWorking == null ? "—" : formatHM(weekWorking)}</dd></div>
            <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">This month</dt><dd className="text-lg font-black tabular-nums">{monthWorking == null ? "—" : formatHM(monthWorking)}</dd></div>
          </dl>
          {life.idle.monitored > 0 && <p data-testid="lifetime-idle" className="mt-3 rounded-xl bg-muted/60 p-3 text-sm">Since idle tracking began: confirmed idle <strong className="tabular-nums">{formatHM(life.idle.idle)}</strong> ({idlePercent(life.idle)}% of monitored shift time) · away / unverified <strong className="tabular-nums">{formatHM(life.idle.away)}</strong> · calculated active <strong className="tabular-nums text-primary">{formatHM(activeSeconds(life.idle))}</strong>. <span className="text-muted-foreground">None of this is taken off the verified hours above.</span></p>}
          <div className="mt-3">
            <p className="text-xs font-bold">Hours by role held at clock-in</p>
            {life.byRole.length ? <ul className="mt-1 flex flex-wrap gap-2">{life.byRole.map((r) => <li key={r.role} className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm"><RoleBadge role={r.role} /><span className="font-bold tabular-nums">{formatHM(r.working)}</span><span className="text-xs text-muted-foreground">{r.shifts} {r.shifts === 1 ? "shift" : "shifts"}</span></li>)}</ul>
              : <p className="mt-1 text-sm text-muted-foreground">No clock records yet, so there are no hours to group by role.</p>}
            {d.assignments.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Current roles: {d.assignments.map((a) => `${roleName(a.role)} since ${longDate(a.assigned_at)}`).join(" · ")}. Roles held earlier and later removed are not kept, so they cannot be shown.</p>}
          </div>
          {d.truncated && <p role="status" className="mt-2 text-xs font-semibold text-warning">There are more shifts than one report can read, so the lifetime total may be short.</p>}
          <div data-testid="lifetime-before" className="mt-3 rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
            <p className="font-bold text-foreground">Before the time clock (not counted as hours)</p>
            <p className="mt-1">The time clock was added in December 2026. No hours exist from before then, for anyone, and none are estimated.</p>
            {d.prior == null ? <p className="mt-1">Earlier account activity could not be read.</p>
              : d.prior.actions > 0 && d.prior.first ? <p className="mt-1">The audit history holds {d.prior.actions.toLocaleString("en-US")} account {d.prior.actions === 1 ? "action" : "actions"} by {who}, from {longDate(d.prior.first)}{d.prior.last ? ` to ${longDate(d.prior.last)}` : ""}. These show the account was used on those dates, not how long anyone worked.</p>
              : <p className="mt-1">The audit history holds no earlier account actions by {who}.</p>}
            {life.shifts === 0 && <p className="mt-1">{you ? "To start recording, read and accept the notice, then use Clock In." : "This person has not clocked in yet."}</p>}
          </div>
        </>}
    </section>
  );
}
