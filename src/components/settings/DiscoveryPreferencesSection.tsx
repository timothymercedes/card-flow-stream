import { useEffect, useState } from 'react';
import { Plus, RotateCcw, Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useDiscoveryPreferences } from '@/hooks/useDiscoveryPreferences';
import { useAccountSyncStatus } from '@/hooks/useAccountSync';
import { normalizeDiscovery } from '@/lib/discoveryPreferences';
import { readSynced, writeSynced } from '@/lib/accountSync';
import { normalizeHistory } from '@/lib/activityHistory';
import { supabase } from '@/integrations/supabase/client';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export function DiscoveryPreferencesSection() {
  useTxLanguage();
  const { preferences, learned, history, ready, save, userId } = useDiscoveryPreferences();
  const syncStatus = useAccountSyncStatus();
  const [draft, setDraft] = useState(preferences);
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setDraft(preferences), [preferences]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);
  const add = () => { if (!term.trim()) return; setDraft(p => normalizeDiscovery({ ...p, exclusions: [...p.exclusions, term] })); setTerm(''); };
  async function persist() {
    if (!userId || busy || !ready) return;
    setBusy(true); setFailed(false);
    const next = normalizeHistory({ ...history, discovery: draft });
    try {
      const result = await writeSynced(supabase, userId, 'activity', next);
      if (result !== 'ok') throw new Error('save');
      const answer = await readSynced(supabase, userId, 'activity');
      if (answer.status !== 'ok' || JSON.stringify(normalizeHistory(answer.payload).discovery) !== JSON.stringify(draft)) throw new Error('readback');
      save(next);
      toast.success(tx('Discovery preferences saved'));
    } catch { setFailed(true); toast.error(tx('Your preferences could not be saved. Please try again.')); }
    finally { setBusy(false); }
  }
  if (!ready) return <p role="status" className="py-4 text-sm text-muted-foreground">{tx('Loading…')}</p>;
  return <section aria-label={tx('Discovery preferences')} className="space-y-4 border-t border-border pt-5">
    <h2 className="text-lg font-bold">{tx('Discovery preferences')}</h2>
    <div className="divide-y divide-border">
      <label className="flex min-h-14 items-center justify-between gap-4 py-3"><span className="text-sm font-semibold">{tx('Personalized recommendations')}</span><Switch checked={draft.enabled} disabled={busy} onCheckedChange={enabled => setDraft(p => ({ ...p, enabled }))} /></label>
      <label className="flex min-h-14 items-center justify-between gap-4 py-3"><span className="text-sm font-semibold">{tx('Learn from my viewing activity')}</span><Switch checked={draft.learning} disabled={busy || !draft.enabled} onCheckedChange={learning => setDraft(p => ({ ...p, learning }))} /></label>
    </div>
    <div className="space-y-3">
      <h3 className="text-sm font-bold">{tx('Excluded topics, brands and products')}</h3>
      <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); add(); }}>
        <Input value={term} disabled={busy} onChange={e => setTerm(e.target.value)} maxLength={100} aria-label={tx('Topic, brand, franchise, category or product')} placeholder={tx('Topic, brand, franchise, category or product')} />
        <Button type="submit" variant="outline" size="icon" disabled={busy || !term.trim()} aria-label={tx('Add exclusion')} title={tx('Add exclusion')}><Plus /></Button>
      </form>
      <ul className="flex flex-wrap gap-2">{draft.exclusions.map(value => <li key={value} className="inline-flex max-w-full items-center gap-1 rounded-md border border-border pl-3 text-sm"><span className="break-words">{value}</span><Button variant="ghost" size="icon" disabled={busy} aria-label={tx('Remove exclusion {{term}}', { term: value })} title={tx('Remove exclusion {{term}}', { term: value })} onClick={() => setDraft(p => ({ ...p, exclusions: p.exclusions.filter(x => x !== value) }))}><X className="h-4 w-4" /></Button></li>)}</ul>
      <p className="text-xs text-muted-foreground">{tx('Intentional searches still include excluded content.')}</p>
    </div>
    <div className="space-y-2">
      <h3 className="text-sm font-bold">{tx('Private activity interests')}</h3>
      <p className="text-sm text-muted-foreground">{draft.resetAt !== preferences.resetAt || !draft.enabled || !draft.learning || !learned.length ? tx('No activity interests') : learned.join(', ')}</p>
      <Button variant="outline" disabled={busy} onClick={() => setDraft(p => ({ ...p, resetAt: Date.now() }))}><RotateCcw className="h-4 w-4" />{tx('Reset learned interests')}</Button>
    </div>
    <div className="space-y-2">
      <h3 className="text-sm font-bold">{tx('Hidden posts')}</h3>
      <p className="text-sm text-muted-foreground" data-testid="hidden-post-count">{draft.hidden.length ? tx('Posts hidden from your feed: {{label}}', { label: draft.hidden.length }) : tx('No hidden posts')}</p>
      <Button variant="outline" disabled={busy || !draft.hidden.length} onClick={() => setDraft(p => ({ ...p, hidden: [] }))}><RotateCcw className="h-4 w-4" />{tx('Show hidden posts again')}</Button>
    </div>
    {failed && <p role="alert" className="text-sm text-destructive">{tx('Your preferences could not be saved. Please try again.')}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p role="status" className="text-xs text-muted-foreground">{syncStatus === 'on' ? tx('Private to your account') : tx('Account saving is unavailable right now.')}</p><Button disabled={busy || !dirty} onClick={() => void persist()}><Save className="h-4 w-4" />{busy ? tx('Saving…') : tx('Save preferences')}</Button></div>
  </section>;
}
