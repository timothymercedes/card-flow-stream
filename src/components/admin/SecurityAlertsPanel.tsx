import { useEffect, useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { getSecurityAccountAlertsFn, getSecurityAlertsFn, resolveSecurityAlertsFn } from '@/lib/trustSafety.functions';
import { eventLabel, groupSessions, reviewNoteProblem, type AccountSummary, type AlertKind, type SecurityEvent } from '@/lib/signInAlerts';
import { RISK_REASON_LABEL, type SignInRiskReason } from '@/lib/signInRisk';
import { Button } from '@/components/ui/button';

type Status = 'open' | 'resolved' | 'all';
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const tone = (level: string) => (level === 'critical' || level === 'high' ? 'bg-destructive/15 text-destructive' : level === 'medium' ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground');
const line = (e: SecurityEvent) => `${eventLabel(e.event)}${e.place ? ` (${e.place}${e.country ? `, ${e.country}` : ''})` : e.country ? ` (${e.country})` : ''}${e.status === 'resolved' ? ' · reviewed' : ''}`;
const field = 'h-11 rounded-lg border border-border bg-card px-3 text-sm outline-hidden focus-visible:border-primary';
const KINDS: { key: AlertKind; label: string }[] = [{ key: 'investigation', label: 'Investigations' }, { key: 'routine', label: 'Routine device alerts' }, { key: 'all', label: 'Everything' }];
const ADVICE: Record<string, string> = { ask_member_to_verify: 'Suggested: ask the member to confirm it was them before deciding.', fraud_investigation: 'Suggested: open a fraud investigation.' };
const REFRESH = ['security-alerts', 'security-account-alerts', 'security-alert-counts', 'management-attention'];

/** What you checked: one note box with the reason the buttons are off, so a review is never silently blocked. */
function ReviewNote({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const problem = reviewNoteProblem(value);
  return (
    <label className="block" htmlFor={id}><span className="mb-1 block font-medium">What you checked (required)</span>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={2} maxLength={500} aria-describedby={`${id}-help`} className="w-full rounded-lg border border-border bg-background p-2 text-sm outline-hidden focus-visible:border-primary" />
      <span id={`${id}-help`} role="status" className={`mt-1 block text-xs ${problem ? 'text-warning' : 'text-muted-foreground'}`}>{problem ?? 'Your note is saved with the review in the administration history.'}</span>
    </label>
  );
}

function AccountAlerts({ account, status, kind, onReviewed }: { account: AccountSummary; status: Status; kind: AlertKind; onReviewed: () => void }) {
  const load = useServerFn(getSecurityAccountAlertsFn), resolve = useServerFn(resolveSecurityAlertsFn);
  const [note, setNote] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['security-account-alerts', account.userId, status, kind], initialPageParam: 0, retry: false, staleTime: 15_000,
    queryFn: ({ pageParam }) => load({ data: { userId: account.userId, status, kind, offset: pageParam } }),
    getNextPageParam: (last) => (last.offset + last.events.length < last.total ? last.offset + last.events.length : undefined),
  });
  const review = useMutation({
    mutationFn: (v: { scope: 'routine' | 'investigation'; eventId?: string }) => resolve({ data: { userId: account.userId, note, scope: v.scope, eventId: v.eventId ?? null } }),
    onSuccess: (r) => { toast.success(r.resolved === 0 ? 'Nothing was left to review.' : `${r.resolved} ${r.resolved === 1 ? 'alert' : 'alerts'} marked reviewed${r.remaining ? `; ${r.remaining} still open` : ''}`); setNote(''); onReviewed(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'The alerts could not be updated.'),
  });
  const events = (q.data?.pages ?? []).flatMap((p) => p.events);
  const first = q.data?.pages[0];
  const blocked = reviewNoteProblem(note) !== null || review.isPending;
  const id = `review-note-${account.userId}`;
  return (
    <div className="space-y-3 border-t border-border px-4 py-4 text-sm">
      <p>{Object.entries(account.kinds).map(([k, n]) => `${n} × ${eventLabel(k).toLowerCase()}`).join(' · ')}</p>
      {first?.context && <p className="text-muted-foreground">Behind this account: {first.context.sampled ? 'at least ' : ''}{first.context.devices} device records, {first.context.browsers} {first.context.browsers === 1 ? 'kind of browser' : 'kinds of browser'} and {first.context.networks} {first.context.networks === 1 ? 'network' : 'networks'}. Many device records on few browsers and networks usually means new browser sessions (private windows, cleared browser data or preview windows), not many people.</p>}
      {q.isPending ? <p role="status" className="text-muted-foreground">Loading alerts…</p>
        : q.isError ? <div role="alert"><p>These alerts couldn’t load.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void q.refetch()}>Try again</Button></div>
        : events.length === 0 ? <p className="text-muted-foreground">No alerts match this view.</p>
        : (
          <ul className="max-h-80 space-y-1 overflow-y-auto rounded-lg bg-background p-3 text-xs" data-testid="alert-sessions">
            {groupSessions(events).map((g) => g.total === 1 ? (() => { const e = g.events[0]!; return (
              <li key={e.id} className="py-0.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3"><span>{line(e)}</span><time dateTime={e.created_at} className="text-muted-foreground">{when(e.created_at)}</time></div>
                {(e.reasons?.length ?? 0) > 0 && e.event !== 'new_device' && e.event !== 'recognised_browser' && <p className="text-muted-foreground">Signals{e.score != null ? ` (score ${e.score} of 100)` : ''}: {e.reasons!.map((r) => RISK_REASON_LABEL[r as SignInRiskReason] ?? r.replace(/_/g, ' ')).join(' · ')}. {e.advice ? ADVICE[e.advice] ?? '' : ''}</p>}
                {e.status === 'resolved' && e.resolution_note && <p className="text-muted-foreground">Note: {e.resolution_note}</p>}
                {e.status === 'open' && !(e.event === 'new_device' && e.risk_level === 'low') && <Button size="sm" variant="outline" className="mt-1 h-8" disabled={blocked} onClick={() => review.mutate({ scope: 'investigation', eventId: e.id })}>Mark this alert reviewed</Button>}
              </li>
            ); })() : (
              <li key={g.session}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap justify-between gap-x-3 py-0.5"><span className="font-medium">{g.total} alerts from the same browser on the same network{g.open ? ` · ${g.open} to review` : ' · reviewed'}</span><span className="text-muted-foreground">{when(g.firstAt)} to {when(g.lastAt)}</span></summary>
                  <ol className="ml-3 mt-1 space-y-0.5 border-l border-border pl-3">{g.events.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-x-3"><span>{line(e)}</span><time dateTime={e.created_at} className="text-muted-foreground">{when(e.created_at)}</time></li>)}</ol>
                </details>
              </li>
            ))}
          </ul>
        )}
      {first && <p className="text-xs text-muted-foreground">Showing {events.length} of {first.total}. All remain on record.{q.hasNextPage && <Button variant="link" size="sm" className="h-auto px-1 py-0 text-xs" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading…' : 'Load 100 more'}</Button>}</p>}
      {(account.openInvestigation > 0 || account.openRoutine > 0) && status !== 'resolved' && (
        <div className="space-y-2">
          <ReviewNote id={id} value={note} onChange={setNote} />
          <div className="flex flex-wrap gap-2">
            {account.openInvestigation > 0 && <Button size="sm" data-testid="review-investigation" disabled={blocked} onClick={() => review.mutate({ scope: 'investigation' })}>{review.isPending ? 'Saving…' : `Mark ${account.openInvestigation} investigation ${account.openInvestigation === 1 ? 'alert' : 'alerts'} reviewed`}</Button>}
            {account.openRoutine > 0 && <Button size="sm" variant="outline" data-testid="review-routine" disabled={blocked} onClick={() => review.mutate({ scope: 'routine' })}>{review.isPending ? 'Saving…' : `Mark ${account.openRoutine} routine device ${account.openRoutine === 1 ? 'alert' : 'alerts'} reviewed`}</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Routine means a low-risk alert for a device not seen before, with no other risk signal. Investigation alerts (a new country, impossible travel, two distant devices at once, or several signals together) are reviewed separately and are never included in a routine review. Every alert is kept, and each review is recorded with your note.</p>
        </div>
      )}
    </div>
  );
}

/**
 * Security alerts: genuine investigations kept apart from routine device alerts, counted on the server over every
 * alert on record and shown a page of accounts at a time. Each review needs a written reason and is recorded in the
 * administration history; the count shown afterwards is read back from the saved records.
 */
export function SecurityAlertsPanel() {
  const load = useServerFn(getSecurityAlertsFn), resolve = useServerFn(resolveSecurityAlertsFn);
  const client = useQueryClient();
  const [severity, setSeverity] = useState<'all' | 'low' | 'medium' | 'high' | 'critical'>('all');
  const [status, setStatus] = useState<Status>('open');
  const [kind, setKind] = useState<AlertKind>('investigation');
  const [typed, setTyped] = useState(''), [account, setAccount] = useState('');
  const [days, setDays] = useState(0);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [bulkNote, setBulkNote] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setAccount(typed), 350); return () => window.clearTimeout(t); }, [typed]);
  useEffect(() => { setPage(1); setOpenId(null); }, [severity, status, kind, account, days]);
  const q = useQuery({ queryKey: ['security-alerts', status, kind, severity, days, account, page], queryFn: () => load({ data: { status, kind, severity, sinceDays: days, account, page } }), staleTime: 15_000, retry: false, placeholderData: keepPreviousData });
  const refresh = () => { for (const key of REFRESH) void client.invalidateQueries({ queryKey: [key] }); };
  const bulk = useMutation({
    mutationFn: () => resolve({ data: { userId: null, note: bulkNote, scope: 'routine' } }),
    onSuccess: (r) => { toast.success(`${r.resolved} routine device ${r.resolved === 1 ? 'alert' : 'alerts'} marked reviewed${r.remaining ? `; ${r.remaining} still open` : ''}`); setBulkNote(''); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'The alerts could not be updated.'),
  });
  const t = q.data?.totals;
  return (
    <section className="space-y-3" data-testid="security-alerts" aria-label="Security alerts">
      <div>
        <h2 className="text-base font-semibold">Security alerts by account</h2>
        <p className="text-sm text-muted-foreground">Investigations are sign-ins where several risk signals appeared together. Routine device alerts are kept as history and never mean fraud on their own. Every alert is kept with its original time.</p>
      </div>
      {t && (
        <dl className="grid grid-cols-2 gap-2 text-sm" data-testid="security-totals">
          <div className="rounded-lg border border-border bg-card p-3"><dt className="text-xs text-muted-foreground">Investigations to review</dt><dd className="text-lg font-semibold">{t.openInvestigation} <span className="text-xs font-normal text-muted-foreground">on {t.investigationAccounts} {t.investigationAccounts === 1 ? 'account' : 'accounts'}</span></dd></div>
          <div className="rounded-lg border border-border bg-card p-3"><dt className="text-xs text-muted-foreground">Routine device alerts to review</dt><dd className="text-lg font-semibold">{t.openRoutine} <span className="text-xs font-normal text-muted-foreground">on {t.routineAccounts} {t.routineAccounts === 1 ? 'account' : 'accounts'}</span></dd></div>
        </dl>
      )}
      {q.data && !q.data.complete && <p role="status" className="rounded-lg border border-warning/40 p-3 text-sm">Not every stored alert could be counted just now, so these totals may be low. Every stored alert is kept. Refresh to try again.</p>}
      <div role="group" aria-label="Kind of alert" className="flex flex-wrap gap-2">
        {KINDS.map((k) => <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)} className={`min-h-11 rounded-full px-4 text-sm font-medium ring-1 ${kind === k.key ? 'bg-primary text-primary-foreground ring-primary' : 'bg-card ring-border hover:bg-foreground/5'}`}>{k.label}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <label><span className="sr-only">Severity</span><select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)} className={field}><option value="all">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <label><span className="sr-only">Status</span><select value={status} onChange={(e) => setStatus(e.target.value as Status)} className={field}><option value="open">Needs review</option><option value="resolved">Reviewed</option><option value="all">All</option></select></label>
        <label><span className="sr-only">Date</span><select value={days} onChange={(e) => setDays(Number(e.target.value))} className={field}><option value={0}>Any date</option><option value={1}>Last 24 hours</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option></select></label>
        <label className="min-w-0 flex-1 basis-40"><span className="sr-only">Account</span><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Username or member ID" className={`${field} w-full`} /></label>
      </div>
      {kind === 'routine' && status === 'open' && t && t.openRoutine > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm" data-testid="bulk-routine">
          <p className="font-medium">Review every routine device alert at once</p>
          <p className="text-xs text-muted-foreground">Marks all {t.openRoutine} low-risk new-device alerts on {t.routineAccounts} {t.routineAccounts === 1 ? 'account' : 'accounts'} as reviewed. Investigations are not touched. Nothing is deleted, and the review is recorded in the administration history with your note.</p>
          <ReviewNote id="review-note-all" value={bulkNote} onChange={setBulkNote} />
          <Button size="sm" data-testid="review-routine-all" disabled={reviewNoteProblem(bulkNote) !== null || bulk.isPending} onClick={() => bulk.mutate()}>{bulk.isPending ? 'Saving…' : `Mark all ${t.openRoutine} routine device alerts reviewed`}</Button>
        </div>
      )}
      {q.isPending ? <p role="status" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Loading security alerts…</p>
        : q.isError ? <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm"><p>Security alerts couldn’t load.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void q.refetch()}>Try again</Button></div>
        : q.data.accounts.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{kind === 'investigation' && status === 'open' ? 'No investigations need review.' : 'No accounts match these filters.'}</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {q.data.accounts.map((i) => {
              const expanded = openId === i.userId;
              const open = i.openInvestigation + i.openRoutine, total = open + i.reviewed;
              return (
                <li key={i.userId}>
                  <button type="button" onClick={() => setOpenId(expanded ? null : i.userId)} aria-expanded={expanded} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-foreground/5">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{i.username ? `@${i.username}` : `Member ${i.userId.slice(0, 8)}`}</span>
                      <span className="block truncate text-xs text-muted-foreground">{status === 'resolved' ? `${i.reviewed} reviewed` : status === 'open' ? `${open} to review` : `${open} to review · ${total} in all`} · {when(i.firstAt)} to {when(i.lastAt)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone(i.highest)}`}>{i.highest}</span>
                  </button>
                  {expanded && <AccountAlerts account={i} status={status} kind={kind} onReviewed={refresh} />}
                </li>
              );
            })}
          </ul>
        )}
      {q.data && q.data.pages > 1 && (
        <nav aria-label="Accounts" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={q.data.page <= 1 || q.isFetching} onClick={() => setPage(q.data.page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {q.data.page} of {q.data.pages} · {q.data.accountsTotal} accounts</span>
          <Button variant="outline" size="sm" disabled={q.data.page >= q.data.pages || q.isFetching} onClick={() => setPage(q.data.page + 1)}>Next</Button>
        </nav>
      )}
    </section>
  );
}
