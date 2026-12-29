import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { getSecurityAlertsFn, resolveSecurityAlertsFn } from '@/lib/trustSafety.functions';
import { eventLabel, filterInvestigations, groupSessions, type SecurityEvent } from '@/lib/signInAlerts';
import { Button } from '@/components/ui/button';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const tone = (level: string) => (level === 'critical' || level === 'high' ? 'bg-destructive/15 text-destructive' : level === 'medium' ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground');
const line = (e: SecurityEvent) => `${eventLabel(e.event)}${e.country ? ` (${e.country})` : ''}${e.status === 'resolved' ? ' · reviewed' : ''}`;
const field = 'h-11 rounded-lg border border-border bg-card px-3 text-sm outline-hidden focus-visible:border-primary';

/**
 * Security alerts as investigations: one row per account with every underlying alert kept and dated inside it.
 * Marking an account reviewed needs a written reason and is recorded in the administration history.
 */
export function SecurityAlertsPanel() {
  const load = useServerFn(getSecurityAlertsFn), resolve = useServerFn(resolveSecurityAlertsFn);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ['security-alerts'], queryFn: () => load(), staleTime: 30_000, retry: false });
  const [shown, setShown] = useState(100);
  const [severity, setSeverity] = useState('all');
  const [status, setStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const [account, setAccount] = useState('');
  const [days, setDays] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const review = useMutation({
    mutationFn: (v: { userId: string; scope: 'all' | 'routine' }) => resolve({ data: { userId: v.userId, note, scope: v.scope } }),
    onSuccess: (r) => { toast.success(`${r.resolved} ${r.resolved === 1 ? 'alert' : 'alerts'} marked reviewed`); setNote(''); void client.invalidateQueries({ queryKey: ['security-alerts'] }); void client.invalidateQueries({ queryKey: ['management-attention'] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'The alerts could not be updated.'),
  });
  const list = filterInvestigations(q.data?.investigations ?? [], { severity, status, account, ...(days ? { sinceDays: days } : {}) });
  useEffect(() => { setShown(100); }, [severity, status, account, days]);
  return (
    <section className="space-y-3" data-testid="security-alerts" aria-label="Security alerts">
      <div>
        <h2 className="text-base font-semibold">Security alerts by account</h2>
        <p className="text-sm text-muted-foreground">Alerts for one account are reviewed together. Every alert is kept with its original time.{q.data ? ` ${q.data.openEvents} open, ${q.data.openSerious} medium or higher.` : ''}</p>
      </div>
      {q.data?.bounded && <p role="status" className="rounded-lg border border-warning/40 p-3 text-sm">This is a partial security history; counts shown are not the full totals. Every stored alert is kept.</p>}
      <div className="flex flex-wrap gap-2">
        <label><span className="sr-only">Severity</span><select value={severity} onChange={(e) => setSeverity(e.target.value)} className={field}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <label><span className="sr-only">Status</span><select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={field}><option value="open">Needs review</option><option value="resolved">Reviewed</option><option value="all">All</option></select></label>
        <label><span className="sr-only">Date</span><select value={days} onChange={(e) => setDays(Number(e.target.value))} className={field}><option value={0}>Any date</option><option value={1}>Last 24 hours</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option></select></label>
        <label className="min-w-0 flex-1 basis-40"><span className="sr-only">Account</span><input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Username or member ID" className={`${field} w-full`} /></label>
      </div>
      {q.isPending ? <p role="status" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Loading security alerts…</p>
        : q.isError ? <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm"><p>Security alerts couldn’t load.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void q.refetch()}>Try again</Button></div>
        : list.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No accounts match these filters.</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {list.slice(0, shown).map((i) => {
              const expanded = openId === i.userId;
              return (
                <li key={i.userId}>
                  <button type="button" onClick={() => { setOpenId(expanded ? null : i.userId); setNote(''); }} aria-expanded={expanded} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-foreground/5">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{i.username ? `@${i.username}` : `Member ${i.userId.slice(0, 8)}`}</span>
                      <span className="block truncate text-xs text-muted-foreground">{i.open > 0 ? `${i.open} to review` : 'Reviewed'} · {i.total} in all · {when(i.firstAt)} to {when(i.lastAt)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone(i.highest)}`}>{i.highest}</span>
                  </button>
                  {expanded && (
                    <div className="space-y-3 border-t border-border px-4 py-4 text-sm">
                      <p>{Object.entries(i.kinds).map(([k, n]) => `${n} × ${eventLabel(k).toLowerCase()}`).join(' · ')}</p>
                      {i.context && <p className="text-muted-foreground">Behind these alerts: {i.context.devices} device records, {i.context.browsers} {i.context.browsers === 1 ? 'kind of browser' : 'kinds of browser'} and {i.context.networks} {i.context.networks === 1 ? 'network' : 'networks'}. Many device records on few browsers and networks usually means new browser sessions (private windows, cleared browser data or preview windows), not many people.</p>}
                      <ul className="max-h-80 space-y-1 overflow-y-auto rounded-lg bg-background p-3 text-xs" data-testid="alert-sessions">
                        {groupSessions(i.events).map((g) => g.total === 1 ? (
                          <li key={g.events[0]!.id} className="flex flex-wrap justify-between gap-x-3 py-0.5"><span>{line(g.events[0]!)}</span><time dateTime={g.events[0]!.created_at} className="text-muted-foreground">{when(g.events[0]!.created_at)}</time></li>
                        ) : (
                          <li key={g.session}>
                            <details>
                              <summary className="flex cursor-pointer flex-wrap justify-between gap-x-3 py-0.5"><span className="font-medium">{g.total} alerts from the same browser on the same network{g.open ? ` · ${g.open} to review` : ' · reviewed'}</span><span className="text-muted-foreground">{when(g.firstAt)} to {when(g.lastAt)}</span></summary>
                              <ol className="ml-3 mt-1 space-y-0.5 border-l border-border pl-3">{g.events.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-x-3"><span>{line(e)}</span><time dateTime={e.created_at} className="text-muted-foreground">{when(e.created_at)}</time></li>)}</ol>
                            </details>
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted-foreground">Alerts are grouped only when both the browser and the network match earlier sign-ins on this account; a shared network alone never groups or trusts a device.</p>
                      {i.total > i.events.length && <p className="text-xs text-muted-foreground">Showing the latest {i.events.length} of {i.total}. All remain on record.</p>}
                      {i.open > 0 && (
                        <div className="space-y-2">
                          <label className="block"><span className="mb-1 block font-medium">What you checked (required)</span>
                            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-border bg-background p-2 text-sm outline-hidden focus-visible:border-primary" /></label>
                          <Button size="sm" disabled={note.trim().length < 10 || review.isPending || i.total > i.events.length || q.data?.bounded === true} onClick={() => review.mutate({ userId: i.userId, scope: 'all' })}>{review.isPending ? 'Saving…' : `Mark ${i.open} reviewed`}</Button>
                          {i.openRoutine > 0 && (
                            <div className="space-y-1">
                              <Button size="sm" variant="outline" data-testid="review-routine" disabled={note.trim().length < 10 || review.isPending} onClick={() => review.mutate({ userId: i.userId, scope: 'routine' })}>Mark routine new-device alerts reviewed ({q.data?.bounded ? 'all on record' : i.openRoutine})</Button>
                              <p className="text-xs text-muted-foreground">Only low-risk alerts for a new device ID in a country this account already used. New-country and impossible-travel alerts stay open for their own review. Every alert is kept, and this review is recorded with your note.</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      {list.length > shown && <Button variant="outline" onClick={() => setShown(n => n + 100)}>Show more accounts ({list.length - shown} remaining)</Button>}
    </section>
  );
}
