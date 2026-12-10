// The phone and video buttons in a conversation, and that conversation's call history.
import { useEffect, useState } from 'react';
import { History, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { callOutcome, clock, type CallHistoryRow, type CallKind, type CallOutcome } from '@/lib/privateCall';
import { usePrivateCall, type CallTarget } from './PrivateCallProvider';

const db = supabase as any;
type Props = { target: CallTarget; disabled?: boolean };

export function CallButtons({ target, disabled = false }: Props) {
  useTxLanguage();
  const { blocked, start, status } = usePrivateCall();
  const [history, setHistory] = useState(false);
  const group = 'group' in target;
  const paused = (kind: CallKind) => (kind === 'video' && status?.allow_video === false) || (group && status?.allow_group === false);
  const place = (kind: CallKind) => {
    if (blocked) return void toast(blocked, { duration: 7000 });
    if (paused(kind)) return void toast(kind === 'video' && status?.allow_video === false ? tx('Video calls are paused right now') : tx('Group calls are paused right now'));
    void start(kind, target);
  };
  return <>
    <Button size="icon" variant="ghost" disabled={disabled} onClick={() => place('voice')} title={blocked ?? tx('Voice call')} aria-label={tx('Voice call')} data-testid="call-voice" className={blocked ? 'opacity-50' : ''}><Phone className="h-4 w-4" /></Button>
    <Button size="icon" variant="ghost" disabled={disabled} onClick={() => place('video')} title={blocked ?? tx('Video call')} aria-label={tx('Video call')} data-testid="call-video" className={blocked ? 'opacity-50' : ''}><Video className="h-4 w-4" /></Button>
    <Button size="icon" variant="ghost" onClick={() => setHistory(true)} title={tx('Call history')} aria-label={tx('Call history')} data-testid="call-history"><History className="h-4 w-4" /></Button>
    {history && <CallHistory target={target} canCall={!disabled} onClose={() => setHistory(false)} onCall={kind => { setHistory(false); place(kind); }} />}
  </>;
}

const LABEL: Record<CallOutcome, string> = { completed: 'Completed call', ongoing: 'Call in progress', outgoing: 'Outgoing call', incoming: 'Incoming call', missed: 'Missed call', declined: 'Declined call', cancelled: 'Cancelled call', unanswered: 'No answer' };

function CallHistory({ target, canCall, onClose, onCall }: { target: CallTarget; canCall: boolean; onClose: () => void; onCall: (kind: CallKind) => void }) {
  const { user } = useAuth();
  const { blocked, status } = usePrivateCall();
  const [rows, setRows] = useState<CallHistoryRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const peer = 'peer' in target ? target.peer : null;
  const key = 'group' in target ? target.group.id : target.peer.id;
  useEffect(() => {
    let cancelled = false;
    void db.rpc('private_call_history', { _peer: peer?.id ?? null, _group: peer ? null : key, _limit: 50 }).then(({ data, error }: { data: CallHistoryRow[] | null; error: unknown }) => {
      if (cancelled) return;
      if (error) setFailed(true); else setRows(data ?? []);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  async function report(row: CallHistoryRow) {
    const who = peer?.id ?? (row.created_by !== user?.id ? row.created_by : null);
    if (!who) return;
    const reason = window.prompt(tx('What went wrong on this call? Your report goes to PullBid Live staff, not to the other person.'));
    if (!reason || reason.trim().length < 3) return;
    setReporting(row.call_id);
    const { error } = await db.rpc('private_call_report', { _call: row.call_id, _user: who, _reason: reason });
    setReporting(null);
    if (error) toast.error(tx('The report could not be sent. Please try again.')); else toast.success(tx('Report sent. Thank you.'));
  }
  const me = user?.id ?? '';
  return <Dialog open onOpenChange={open => !open && onClose()}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{tx('Call history')}</DialogTitle>
        <DialogDescription>{tx('Calls are free, last up to {{minutes}} minutes and are never recorded. After a connected call there is a {{hours}}-hour pause before the next one.', { minutes: status?.max_minutes ?? 10, hours: Math.round((status?.cooldown_minutes ?? 240) / 60) })}</DialogDescription>
      </DialogHeader>
      {blocked && <p className="rounded-lg border border-border bg-muted/40 p-2.5 text-sm" data-testid="call-blocked">{blocked}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="min-h-11" disabled={!canCall || !!blocked} onClick={() => onCall('voice')}><Phone className="mr-1.5 size-4" />{tx('Voice call')}</Button>
        <Button variant="outline" className="min-h-11" disabled={!canCall || !!blocked} onClick={() => onCall('video')}><Video className="mr-1.5 size-4" />{tx('Video call')}</Button>
      </div>
      <ul className="max-h-80 space-y-1 overflow-y-auto" data-testid="call-history-list">
        {failed && <li className="p-3 text-center text-sm text-destructive">{tx('Call history could not be loaded. Please try again.')}</li>}
        {!failed && rows === null && <li className="p-3 text-center text-sm text-muted-foreground">{tx('Loading…')}</li>}
        {rows?.length === 0 && <li className="p-3 text-center text-sm text-muted-foreground">{tx('No calls in this conversation yet.')}</li>}
        {rows?.map(row => {
          const outcome = callOutcome(row, me);
          const mine = row.created_by === me;
          const Icon = outcome === 'missed' || outcome === 'unanswered' || outcome === 'declined' || outcome === 'cancelled' ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming;
          const when = new Date(row.created_at);
          return <li key={row.call_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border border-border p-2.5">
            <Icon className={`size-4 shrink-0 ${outcome === 'completed' || outcome === 'ongoing' ? 'text-emerald-500' : 'text-destructive'}`} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{tx(LABEL[outcome])} · {row.kind === 'video' ? tx('Video') : tx('Voice')}{outcome === 'completed' ? ` · ${mine ? tx('Outgoing') : tx('Incoming')}` : ''}</p>
              <p className="truncate text-xs text-muted-foreground">{when.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · {when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}{row.seconds != null && row.i_joined ? ` · ${clock(row.seconds)}` : ''}</p>
            </div>
            {row.connected_at && row.i_joined && (peer || !mine) && <Button size="sm" variant="ghost" className="min-h-9 text-xs" disabled={reporting === row.call_id} onClick={() => void report(row)}>{tx('Report')}</Button>}
          </li>;
        })}
      </ul>
    </DialogContent>
  </Dialog>;
}
