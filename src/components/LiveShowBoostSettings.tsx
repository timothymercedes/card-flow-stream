import { useCallback, useEffect, useState } from 'react';
import { Rocket } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PromoCountdown } from '@/components/PromoCountdown';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { useServerFn } from '@tanstack/react-start';
import { getLiveShowBoostSettingsFn, setLiveShowBoostSettingsFn } from '@/lib/liveShowBoost.functions';

type Settings = { allowance_per_week: number; duration_minutes: number; updated_at: string };
type Claim = { id: string; stream_id: string; seller_id: string; starts_at: string; ends_at: string; duration_minutes: number; live_streams?: { title?: string } | null; profiles?: { username?: string } | null };

/** Owner controls for future free show claims; Admins may read but cannot save. */
export function LiveShowBoostSettings({ owner }: { owner: boolean }) {
  useTxLanguage();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const readSettings = useServerFn(getLiveShowBoostSettingsFn);
  const writeSettings = useServerFn(setLiveShowBoostSettingsFn);
  const load = useCallback(async () => {
    const [s, { data: history }] = await Promise.all([
      readSettings(),
      owner ? supabase.from('live_show_free_boosts').select('id,stream_id,seller_id,starts_at,ends_at,duration_minutes').order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
    ]);
    let enriched = (history ?? []) as Claim[];
    if (owner && enriched.length) {
      const [profiles, shows] = await Promise.all([
        supabase.rpc('public_profiles_by_ids', { _ids: [...new Set(enriched.map(c => c.seller_id))] }),
        supabase.from('live_streams').select('id,title').in('id', [...new Set(enriched.map(c => c.stream_id))]),
      ]);
      const names = new Map((profiles.data ?? []).map(p => [p.id, p.username]));
      const titles = new Map((shows.data ?? []).map(s => [s.id, s.title]));
      enriched = enriched.map(c => ({ ...c, profiles: { username: names.get(c.seller_id) ?? undefined }, live_streams: { title: titles.get(c.stream_id) ?? tx('Live show') } }));
    }
    setSettings(s); setClaims(enriched); setError(false);
  }, [owner, readSettings]);
  useEffect(() => { load().catch(() => setError(true)); }, [load]);

  async function save() {
    if (!owner || !settings || saving) return;
    setSaving(true);
    try {
      await writeSettings({ data: { allowance: settings.allowance_per_week, durationMinutes: settings.duration_minutes } });
      toast.success(tx('Live-show boost settings saved')); await load();
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : tx('Live-show settings could not be saved.')); }
    finally { setSaving(false); }
  }

  return <Card className="space-y-3 p-4" data-testid="live-show-boost-settings">
    <div><h2 className="flex items-center gap-2 text-sm font-bold"><Rocket className="size-4 text-gold" />{tx('Live-show free boosts')}</h2><p className="mt-1 text-xs text-muted-foreground">{tx('Separate from Marketplace listing boosts. Reset Monday at midnight Eastern; unused claims never carry over.')}</p></div>
    {error ? <p role="alert" className="text-sm text-destructive">{tx('Live-show settings could not load.')}</p> : !settings ? <p className="text-sm text-muted-foreground">{tx('Loading…')}</p> : <>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Free claims per week')}<input aria-label={tx('Free claims per week')} type="number" min={1} max={10} disabled={!owner} value={settings.allowance_per_week} onChange={e => setSettings({ ...settings, allowance_per_week: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-70" /></label>
        <label className="text-xs font-semibold">{tx('Minutes per boost')}<input aria-label={tx('Minutes per boost')} type="number" min={5} max={240} disabled={!owner} value={settings.duration_minutes} onChange={e => setSettings({ ...settings, duration_minutes: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-70" /></label>
      </div>
      <p className="text-xs text-muted-foreground">{tx('Changes apply to future claims only. Existing boosts keep their original end time.')}</p>
      {owner ? <Button disabled={saving} onClick={() => void save()}>{saving ? tx('Saving…') : tx('Save live-show settings')}</Button> : <p className="text-xs font-semibold text-muted-foreground">{tx('Only the Owner can change these values.')}</p>}
    </>}
    {owner && <div><h3 className="mb-2 text-xs font-bold">{tx('Recent free claims')}</h3>{claims.length ? <ul className="divide-y divide-border text-xs">{claims.map(c => <li key={c.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate"><b>{c.live_streams?.title ?? tx('Live show')}</b> · @{c.profiles?.username ?? tx('seller')} · {c.duration_minutes} {tx('min')}</span><PromoCountdown endsAt={c.ends_at} short /></li>)}</ul> : <p className="text-xs text-muted-foreground">{tx('No free live-show boosts claimed yet.')}</p>}</div>}
  </Card>;
}
