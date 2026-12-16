import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { getOwnerFinanceOverviewFn } from '@/lib/owner-finance.functions';
import { getOwnerTimesheets } from '@/lib/staffTimesheet.functions';
import { getSecurityAlertsFn } from '@/lib/trustSafety.functions';
import { staffTier } from '@/lib/staffPortal';
import { MGMT_DEPARTMENTS, toolVisible, type MgmtTool } from '@/lib/managementCenter';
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
      {owner && <Link to="/admin/owner/pb-hub" className="block rounded-xl border border-primary/40 bg-card p-4"><span className="font-bold text-primary">PB Hub · Phase 2</span><span className="mt-1 block text-sm text-muted-foreground">Private inventory and activation. Public shopping stays off.</span></Link>}
      <Group title="Needs attention" tiles={attention} roles={roles} />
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
