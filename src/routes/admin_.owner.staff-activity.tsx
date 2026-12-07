import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { readOwnerStaffActivity } from '@/lib/staffMonitoring.functions';
import { easternMidnight, easternPeriod, shiftCalendarDay } from '@/lib/easternReporting';
import { Input } from '@/components/ui/input';
import { csvCell } from '@/lib/staffMonitoring';
import { ShieldCheck, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { ShieldCheck as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
import { StaffCodeOwnerPanel } from '@/components/admin/StaffCodeOwnerPanel';

export const Route = createFileRoute('/admin_/owner/staff-activity')({
  head: () => ({ meta: [{ title: 'Owner Staff Activity & Audit History — PullBid Live' }, { name: 'description', content: 'Private owner-authorized staff access history on PullBid Live.' }, { property: 'og:title', content: 'Owner Control Center — PullBid Live' }, { property: 'og:description', content: 'Restricted staff activity and audit history.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex,nofollow' }] }),
  component: OwnerStaffActivity,
});
function OwnerStaffActivity() {
  const { user, loading } = useAuth();
  const read = useServerFn(readOwnerStaffActivity);
  const [page, setPage] = useState(0);
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'owner' | 'admin' | 'moderator' | 'support' | ''>('');
  const request = { page, ...(since ? { since: easternMidnight(since) } : {}), ...(until ? { until: easternMidnight(shiftCalendarDay(until,1)) } : {}), ...(name ? { name } : {}), ...(role ? { role } : {}) };
  const q = useQuery({ queryKey: ['owner-staff-activity', user?.id, page, since, until, name, role], enabled: !!user && !loading,
    queryFn: () => read({ data: request }), staleTime: 0, gcTime: 0 });
  const rows = q.data?.rows ?? [];
  const download = async () => {
    // Re-authorize each export; never export data cached before a role revocation.
    const fresh = await read({ data: request });
    const csv = ['Staff,Role,Section,Time (Eastern)', ...fresh.rows.map(r => [r.staff_username ?? r.staff_id, r.staff_role, r.page, new Date(r.created_at).toLocaleString('en-US', { timeZone: 'America/New_York' })].map(csvCell).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'staff-access-page.csv'; link.click(); URL.revokeObjectURL(url);
  };
  return <AppShell><section className="mx-auto max-w-6xl space-y-5 px-4 py-6">
    <Link to="/admin" className="text-sm text-primary">Owner Portal</Link>
    <Link to="/admin/owner/timesheets" className="ml-4 text-sm font-semibold text-primary">Staff timesheets</Link>
    <div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="gold" title={<>Staff Activity &amp; Audit History</>} subtitle={<>Only the verified owner can open this page.</>} /></div>
    {loading || (user && q.isPending) ? <p role="status">Checking owner access…</p> : !user ? <p role="alert">Access denied. Sign in with the owner account.</p> : q.isError ? <p role="alert">Access denied or history unavailable. Only the verified owner can open this page.</p> : q.data?.owner && <>
      <div role="status" className="border-l-2 border-primary pl-4 text-sm text-muted-foreground">Working-time tracking is awaiting approval. Active, idle, online and session totals are not available.</div>
      <div className="flex flex-wrap gap-2">{(['day','week','month','year'] as const).map(mode => <Button key={mode} variant="outline" size="sm" onClick={() => { const range=easternPeriod(new Date(),mode);setSince(range.since);setUntil(range.until);setPage(0); }}>{mode === 'day' ? 'Today' : mode === 'week' ? 'This week' : mode === 'month' ? 'This month' : 'This year'}</Button>)}</div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Staff name<Input value={name} maxLength={100} onChange={e => {setName(e.target.value);setPage(0);}} /></label>
        <label className="text-sm">Role<select value={role} onChange={e => { const v=e.target.value;if(v === '' || v === 'owner' || v === 'admin' || v === 'moderator' || v === 'support') setRole(v);setPage(0); }} className="mt-1 block rounded-md border border-border bg-background p-2"><option value="">All roles</option>{['owner','admin','moderator','support'].map(r => <option key={r} value={r}>{r}</option>)}</select></label>
        <label className="text-sm">From (Eastern)<input type="date" value={since} onChange={e => { setSince(e.target.value); setPage(0); }} className="mt-1 block rounded-md border border-border bg-background p-2" /></label>
        <label className="text-sm">Through (Eastern)<input type="date" value={until} onChange={e => { setUntil(e.target.value); setPage(0); }} className="mt-1 block rounded-md border border-border bg-background p-2" /></label>
        <Button variant="outline" onClick={() => { void download().catch(() => q.refetch()); }}><Download />Export this page</Button>
      </div>
      <h2 className="text-lg font-semibold">Private page access history</h2>
      {!rows.length ? <p className="text-muted-foreground">No access records in this date range.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-border"><th className="p-3">Staff</th><th className="p-3">Role</th><th className="p-3">Section</th><th className="p-3">Eastern Time</th></tr></thead><tbody>{rows.map(r => <tr key={r.id} className="border-b border-border"><td className="p-3">{r.staff_username ?? r.staff_id}</td><td className="p-3">{r.staff_role}</td><td className="max-w-64 break-words p-3">{r.page}</td><td className="p-3">{new Date(r.created_at).toLocaleString('en-US', { timeZone: 'America/New_York' })}</td></tr>)}</tbody></table></div>}
      <div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Previous history page" disabled={page === 0} onClick={() => setPage(p => p - 1)}><ChevronLeft /></Button><span>Page {page + 1}</span><Button variant="outline" size="icon" aria-label="Next history page" disabled={rows.length < 25} onClick={() => setPage(p => p + 1)}><ChevronRight /></Button></div>
      <StaffCodeOwnerPanel />
    </>}
  </section></AppShell>;
}
