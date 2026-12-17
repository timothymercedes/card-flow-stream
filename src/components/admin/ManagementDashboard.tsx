import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { getOwnerFinanceOverviewFn } from '@/lib/owner-finance.functions';
import { getOwnerTimesheets } from '@/lib/staffTimesheet.functions';
import { getSecurityAlertsFn } from '@/lib/trustSafety.functions';
import { staffTier } from '@/lib/staffPortal';
import { ArrowLeft, Star, X } from 'lucide-react';
import { MGMT_DEPARTMENTS, toolVisible, visibleTools, type MgmtTool } from '@/lib/managementCenter';
import { movePin, togglePin } from '@/lib/managementShortcuts';
import { useMgmtShortcuts } from './useMgmtShortcuts';
import { ToolLink } from './ManagementShell';

type Tile = { label: string; value: number | string | null | undefined; note?: string; tool: string; alert?: boolean };
const TOOLS = new Map<string, MgmtTool>(MGMT_DEPARTMENTS.flatMap((d) => d.tools.map((t) => [t.key, t] as [string, MgmtTool])));
const money = (cents: number | null | undefined) => (cents == null ? null : `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** One figure that opens the records behind it. A figure that could not be read shows a dash, never a zero. */
function StatTile({ tile, roles }: { tile: Tile; roles: readonly string[] }) {
  const tool = TOOLS.get(tile.tool);
  const body = (
    <>
      <span className="block text-xs font-medium text-muted-foreground">{tile.label}</span>
      <span className={`mt-1 block text-2xl font-semibold tabular-nums ${tile.alert ? 'text-primary' : ''}`}>{tile.value ?? '—'}</span>
      {tile.note && <span className="mt-0.5 block text-xs text-muted-foreground">{tile.note}</span>}
    </>
  );
  const cls = 'block min-w-0 rounded-lg border border-border bg-card p-4 text-left';
  return tool && toolVisible(tool, roles)
    ? <ToolLink tool={tool} className={`${cls} transition-colors hover:border-primary/60`}>{body}</ToolLink>
    : <div className={cls}>{body}</div>;
}

/** The staff member's own Quick Access shortcuts and the tools they opened most recently. */
function Shortcuts({ roles }: { roles: readonly string[] }) {
  const [shortcuts, update] = useMgmtShortcuts();
  const offered = visibleTools(roles);
  const pins = shortcuts.pins.flatMap((k) => { const t = offered.get(k); return t ? [t] : []; });
  const recent = shortcuts.recent.filter((k) => !shortcuts.pins.includes(k)).flatMap((k) => { const t = offered.get(k); return t ? [t] : []; }).slice(0, 6);
  const chip = "inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:border-primary/60";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-label="Quick Access" data-testid="dashboard-quick-access">
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Quick Access</h2>
        {pins.length === 0 ? <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">Open any tool and choose “Add to Quick Access” to keep it here and at the top of the menu.</p>
          : <ul className="flex flex-wrap gap-2">{pins.map(({ tool }, i) => (
            <li key={tool.key} className="flex min-w-0 items-center gap-1">
              <ToolLink tool={tool} className={chip}><Star className="h-3.5 w-3.5 shrink-0 fill-current text-primary" aria-hidden="true" /><span className="truncate">{tool.label}</span></ToolLink>
              {pins.length > 1 && <button type="button" disabled={i === 0} aria-label={`Move ${tool.label} earlier`} onClick={() => update((s) => movePin(s, tool.key, -1))} className="flex h-11 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground disabled:opacity-30"><ArrowLeft className="h-4 w-4" aria-hidden="true" /></button>}
              <button type="button" aria-label={`Remove ${tool.label} from Quick Access`} onClick={() => update((s) => togglePin(s, tool.key))} className="flex h-11 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive"><X className="h-4 w-4" aria-hidden="true" /></button>
            </li>))}</ul>}
      </section>
      <section aria-label="Recently visited" data-testid="dashboard-recent">
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Recently visited</h2>
        {recent.length === 0 ? <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">The tools you open will be listed here.</p>
          : <ul className="flex flex-wrap gap-2">{recent.map(({ tool, department }) => <li key={tool.key} className="min-w-0"><ToolLink tool={tool} className={chip}><span className="truncate">{tool.label}</span><span className="hidden shrink-0 text-xs font-normal text-muted-foreground sm:inline">{department.label}</span></ToolLink></li>)}</ul>}
      </section>
    </div>
  );
}

function Group({ title, tiles, roles }: { title: string; tiles: Tile[]; roles: readonly string[] }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{title}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{tiles.map((t) => <StatTile key={t.label} tile={t} roles={roles} />)}</div>
    </section>
  );
}

/**
 * The Management Center dashboard: what needs attention today, each figure opening its records. Every number is a count of
 * real records read as the signed-in staff member, so each role sees only what the database lets it read.
 */
export function ManagementDashboard({ roles, openReports, openSupport, openDisputes, pendingVerifications, counts, signups }: {
  roles: readonly string[]; openReports: number; openSupport: number; openDisputes: number; pendingVerifications: number;
  counts: Record<string, number>; signups: { total: number; last_24h: number; last_7d: number } | null;
}) {
  const tier = staffTier(roles), owner = tier === 'owner', lead = owner || tier === 'admin';
  const extra = useQuery({
    queryKey: ['mgmt-dashboard-extra', tier], enabled: lead, staleTime: 60_000,
    queryFn: async () => {
      const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { const r = await q; return r.error ? null : r.count ?? 0; };
      const open = ['open', 'investigating', 'escalated'] as const;
      const [appeals, assigned, unassigned, urgentCases, urgentTickets] = await Promise.all([
        count(supabase.from('dispute_appeals').select('id', { head: true, count: 'exact' }).in('status', ['submitted', 'assigned', 'under_review'])),
        count(supabase.from('moderation_reports').select('id', { head: true, count: 'exact' }).in('status', open).not('assigned_admin_id', 'is', null)),
        count(supabase.from('moderation_reports').select('id', { head: true, count: 'exact' }).in('status', open).is('assigned_admin_id', null)),
        count(supabase.from('moderation_reports').select('id', { head: true, count: 'exact' }).in('status', open).in('severity', ['high', 'critical'])),
        count(supabase.from('support_tickets').select('id', { head: true, count: 'exact' }).in('status', ['open', 'in_progress']).in('priority', ['high', 'urgent'])),
      ]);
      return { appeals, assigned, unassigned, urgent: urgentCases == null || urgentTickets == null ? null : urgentCases + urgentTickets };
    },
  });
  // Security alerts are readable only through the staff-checked server read, so the same grouped list feeds this figure.
  const loadAlerts = useServerFn(getSecurityAlertsFn);
  const alerts = useQuery({ queryKey: ['security-alerts'], enabled: lead, staleTime: 30_000, retry: false, queryFn: () => loadAlerts() });
  const loadShifts = useServerFn(getOwnerTimesheets);
  const working = useQuery({
    queryKey: ['mgmt-dashboard-working'], enabled: owner, staleTime: 60_000, retry: false,
    queryFn: async () => {
      const now = new Date();
      const r = await loadShifts({ data: { from: new Date(now.getTime() - 2 * 86400000).toISOString(), to: now.toISOString() } });
      if (!r.installed || r.error) return null;
      return new Set((r.shifts as Array<{ staff_id?: string; clock_out?: string | null; adjusted_clock_out?: string | null }>).filter((s) => !(s.adjusted_clock_out ?? s.clock_out)).map((s) => s.staff_id)).size;
    },
  });
  const loadFinance = useServerFn(getOwnerFinanceOverviewFn);
  const finance = useQuery({ queryKey: ['mgmt-dashboard-finance'], enabled: owner, staleTime: 60_000, retry: false, queryFn: () => loadFinance({ data: { sinceDays: 30 } }) });
  const x = extra.data, f = finance.data;
  const wait = <T,>(v: T) => (extra.isPending && lead ? undefined : v);

  const attention: Tile[] = [
    { label: 'New reports', value: lead ? (counts['modReports'] ?? 0) + openReports : openReports, note: 'waiting for review', tool: lead ? 'mod_reports' : 'reports', alert: ((counts['modReports'] ?? 0) + openReports) > 0 },
    { label: 'Open support tickets', value: openSupport, tool: 'support', alert: openSupport > 0 },
    ...(lead ? [
      { label: 'Open disputes', value: openDisputes, tool: 'mod_disputes', alert: openDisputes > 0 },
      { label: 'Orders needing attention', value: counts['issues'], note: `of ${counts['orders'] ?? '—'} orders`, tool: 'orders', alert: (counts['issues'] ?? 0) > 0 },
      { label: 'Pending appeals', value: wait(x?.appeals), tool: 'mod_disputes', alert: (x?.appeals ?? 0) > 0 },
    ] satisfies Tile[] : []),
    ...(tier !== 'support' ? [{ label: 'Pending verifications', value: pendingVerifications, tool: 'verifications', alert: pendingVerifications > 0 }] : []),
    ...(lead ? [
      { label: 'Security alerts', value: alerts.isPending ? undefined : alerts.data ? alerts.data.investigations.filter((i) => i.open > 0).length : null, note: alerts.data ? `accounts to review · ${alerts.data.openSerious} alerts medium or higher` : 'accounts to review', tool: 'fraud_security', alert: (alerts.data?.openSerious ?? 0) > 0 },
      { label: 'Urgent cases', value: wait(x?.urgent), note: 'high-priority reports and tickets', tool: 'mod_reports', alert: (x?.urgent ?? 0) > 0 },
    ] satisfies Tile[] : []),
  ];
  const work: Tile[] = lead ? [
    { label: 'Assigned cases', value: wait(x?.assigned), note: 'reports with a staff member', tool: 'mod_reports' },
    { label: 'Unassigned cases', value: wait(x?.unassigned), note: 'reports nobody has taken', tool: 'mod_reports', alert: (x?.unassigned ?? 0) > 0 },
    { label: 'Registered members', value: signups?.total ?? counts['users'], tool: 'users' },
    { label: 'New members today', value: signups?.last_24h, note: signups ? `${signups.last_7d} this week` : undefined, tool: 'users' } as Tile,
    ...(owner ? [{ label: 'Staff currently working', value: working.isPending ? undefined : working.data, note: 'clocked in now', tool: 'timesheets' }] : []),
  ] : [];
  const company: Tile[] = owner ? [
    { label: 'Company net earnings', value: money(f?.netCents), note: 'last 30 days, tax excluded', tool: 'finance-platform' },
    { label: 'Available company withdrawal', value: money(f?.platform.availableCents), tool: 'finance-payouts' },
    { label: 'My seller earnings', value: money(f?.personal.netPayoutCents), note: 'your own sales, kept separate', tool: 'finance-personal' },
    { label: 'Shipping Reserve', value: money(f?.shipping.netMarginCents), note: 'collected less label costs, last 30 days', tool: 'finance-shipping' },
    { label: 'Company Protection Reserve', value: 'Not active', note: 'prepared, switched off', tool: 'protection-reserve' },
    { label: 'Sales tax held', value: money(f?.salesTax.allTimeHeldCents), note: 'owed to tax authorities, not earnings', tool: 'tax' },
    { label: 'Financial reconciliation', value: 'Review', note: 'records compared with each other', tool: 'finance-integrity' },
    { label: 'Business performance', value: money(f?.grossCents), note: 'gross company revenue, last 30 days', tool: 'finance-overview' },
  ] : [];

  return (
    <div className="space-y-6" data-testid="management-dashboard">
      {owner && <Link to="/admin/owner/pb-hub" className="block rounded-xl border border-primary/40 bg-card p-4"><span className="font-bold text-primary">PB Store · Phase 2</span><span className="mt-1 block text-sm text-muted-foreground">Private inventory and activation. Public shopping stays off.</span></Link>}
      <Shortcuts roles={roles} />
      <section aria-label="Action Center" data-testid="action-center">
        <h2 className="text-base font-semibold">Action Center</h2>
        <p className="mb-2 text-sm text-muted-foreground">Approvals, alerts, disputes and tasks waiting for a decision. Items with something waiting come first.</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{[...attention].sort((a, b) => Number(!!b.alert) - Number(!!a.alert)).map((t) => <StatTile key={t.label} tile={t} roles={roles} />)}</div>
      </section>
      {work.length > 0 && <Group title="Cases and members" tiles={work} roles={roles} />}
      {owner && (
        <>
          <Group title="Company finance · Owner only" tiles={company} roles={roles} />
          {finance.isError && <p role="alert" className="text-sm text-destructive">Company finance figures couldn’t load. Open Finance to see the details.</p>}
        </>
      )}
      <p className="text-xs text-muted-foreground">Every figure counts real records. A dash means the figure could not be read, not that it is zero. Select a figure to open its records.</p>
      {tier && !lead && <p className="text-sm text-muted-foreground">Your menu shows the work your role covers. <Link to="/admin" search={{ tab: 'training' }} className="font-semibold text-primary hover:underline">Open the Training Center</Link> for step-by-step guides.</p>}
    </div>
  );
}
