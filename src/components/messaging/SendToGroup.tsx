import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Check, RefreshCw, Search, Send, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { groupDb, useGroupInbox } from '@/hooks/useGroupChat';
import { sendGroupMessage } from '@/lib/groupChat';
import { notifyGroupMessageFn } from '@/lib/commNotify.functions';
import { tx, useTxLanguage } from '@/lib/phase2Text';

/** Stores a canonical pointer only. Recipient cards recheck access to the original; no private caption or photo is copied. */
export function SendToGroup({ url }: { url: string }) {
  useTxLanguage();
  const { user } = useAuth();
  const inbox = useGroupInbox(user?.id, 'group-share');
  const notify = useServerFn(notifyGroupMessageFn);
  const [query, setQuery] = useState('');
  const [states, setStates] = useState<Record<string, { status: 'sending' | 'sent' | 'failed'; error?: string }>>({});
  const pending = useRef(new Set<string>());
  const version = useRef(0);
  useEffect(() => { ++version.current; pending.current.clear(); setStates({}); setQuery(''); return () => { ++version.current; }; }, [url, user?.id]);
  const groups = inbox.rows.filter(g => g.status === 'active' && g.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  async function send(groupId: string) {
    if (!user || pending.current.has(groupId) || states[groupId]?.status === 'sent') return;
    const sendingVersion = version.current;
    pending.current.add(groupId); setStates(s => ({ ...s, [groupId]: { status: 'sending' } }));
    try {
      const result = await sendGroupMessage(groupDb, groupId, `Shared a PullBid Live link\n${url}`);
      if (result.status !== 'ok') throw new Error(result.status === 'unavailable' ? tx('Group sharing is unavailable.') : result.message);
      if (sendingVersion !== version.current) return;
      setStates(s => ({ ...s, [groupId]: { status: 'sent' } }));
      void notify({ data: { messageId: result.value.id } }).catch(() => {});
    } catch (error) { if (sendingVersion === version.current) setStates(s => ({ ...s, [groupId]: { status: 'failed', error: error instanceof Error ? error.message : tx('The link could not be sent.') } })); }
    finally { if (sendingVersion === version.current) pending.current.delete(groupId); }
  }
  if (!user) return null;
  if (inbox.status === 'loading') return <p role="status" className="py-4 text-sm text-muted-foreground">{tx('Loading groups…')}</p>;
  if (inbox.status !== 'ok') return <div className="space-y-3 py-4"><p role="alert" className="text-sm text-muted-foreground">{tx('Group sharing is unavailable.')}</p><Button variant="outline" onClick={() => void inbox.reload()}><RefreshCw />{tx('Retry')}</Button></div>;
  return <div className="space-y-3">
    <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input type="search" className="pl-9" value={query} onChange={e => setQuery(e.target.value)} maxLength={60} aria-label={tx('Search your groups')} placeholder={tx('Search your groups')} /></div>
    {!groups.length ? <p className="py-4 text-sm text-muted-foreground">{tx(query.trim() ? 'No matching groups.' : 'You have not joined any groups.')}</p> : <ul className="max-h-72 space-y-2 overflow-y-auto">{groups.map(g => {
      const state = states[g.group_id];
      return <li key={g.group_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border p-3"><Users className="h-5 w-5 text-gold" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{g.name}</span>{state?.status === 'failed' && <span role="alert" className="block break-words text-xs text-destructive">{state.error}</span>}</span><Button size="sm" variant={state?.status === 'sent' ? 'outline' : 'default'} disabled={state?.status === 'sending' || state?.status === 'sent'} onClick={() => void send(g.group_id)} aria-label={tx('Send to group {{name}}', { name: g.name })}>{state?.status === 'sent' ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}{tx(state?.status === 'sent' ? 'Sent' : state?.status === 'failed' ? 'Retry' : state?.status === 'sending' ? 'Sending…' : 'Send')}</Button></li>;
    })}</ul>}
  </div>;
}
