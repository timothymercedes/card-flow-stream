import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Reply, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { groupDb } from '@/hooks/useGroupChat';
import { searchGroupMessages } from '@/lib/groupMessageSearch';
import type { GroupMessage } from '@/lib/groupChat';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export function GroupMessageSearch({ groupId, hidden, onReply }: { groupId: string; hidden: ReadonlySet<string>; onReply: (message: GroupMessage) => void }) {
  useTxLanguage();
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<GroupMessage[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const request = useRef(0);
  const busy = useRef(false);
  const load = useCallback(async (offset = 0) => {
    const version = ++request.current;
    busy.current = true; setStatus('loading');
    const result = await searchGroupMessages(groupDb, groupId, query, offset).catch(() => null);
    if (version !== request.current) return;
    busy.current = false;
    if (!result || result.status !== 'ok') { setStatus('error'); return; }
    setRows(previous => offset ? [...previous, ...result.value.rows.filter(row => !previous.some(p => p.id === row.id))] : result.value.rows);
    setNext(result.value.next); setStatus('ok');
  }, [groupId, query]);
  useEffect(() => {
    ++request.current; busy.current = false; setRows([]); setNext(null);
    if (!query.trim()) { setStatus('idle'); return; }
    setStatus('loading'); const timer = setTimeout(() => void load(), 300);
    return () => { clearTimeout(timer); ++request.current; };
  }, [load, query]);
  const visible = rows.filter(row => !hidden.has(row.id));
  return <div className="space-y-3 px-4 pb-6">
    <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input autoFocus type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} aria-label={tx('Search group messages')} placeholder={tx('Search group messages')} className="pl-9" /></div>
    {status === 'error' && <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{tx('Messages could not be searched.')}</p><Button variant="outline" onClick={() => void load()}><RefreshCw />{tx('Retry')}</Button></div>}
    {status === 'ok' && !visible.length && <p className="py-4 text-sm text-muted-foreground">{tx('No matching messages.')}</p>}
    <ul className="space-y-3">{visible.map(message => <li key={message.id} className="border-b border-border pb-3">
      <div className="flex items-center justify-between gap-2"><span className="min-w-0 truncate text-sm font-semibold text-gold">@{message.sender_username}</span><time className="shrink-0 text-xs text-muted-foreground" dateTime={message.created_at}>{new Date(message.created_at).toLocaleString()}</time></div>
      <p className="my-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{message.content}</p>
      <Button size="sm" variant="outline" onClick={() => onReply(message)}><Reply className="h-4 w-4" />{tx('Reply')}</Button>
    </li>)}</ul>
    {status === 'loading' && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tx('Searching messages…')}</div>}
    {next !== null && status === 'ok' && <Button variant="outline" onClick={() => { if (!busy.current) void load(next); }}>{tx('More matching messages')}</Button>}
  </div>;
}