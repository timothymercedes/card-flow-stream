// The member's own calling privacy. The database applies these choices to every call and every
// group invitation, so they cannot be worked around from another screen.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { tx, useTxLanguage } from '@/lib/phase2Text';

const db = supabase as any;
type Prefs = { who_can_call: 'messaging' | 'following' | 'mutual' | 'accepted' | 'nobody'; allow_voice: boolean; allow_video: boolean; allow_group: boolean; silence_calls: boolean; missed_call_notices: boolean };
const DEFAULTS: Prefs = { who_can_call: 'messaging', allow_voice: true, allow_video: true, allow_group: true, silence_calls: false, missed_call_notices: true };

export function CallPrivacySettings({ userId }: { userId: string }) {
  useTxLanguage();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void db.from('private_call_prefs').select('who_can_call, allow_voice, allow_video, allow_group, silence_calls, missed_call_notices').eq('user_id', userId).maybeSingle()
      .then(({ data, error }: { data: Prefs | null; error: unknown }) => { if (cancelled) return; if (error) setFailed(true); else setPrefs(data ?? DEFAULTS); });
    return () => { cancelled = true; };
  }, [userId]);
  async function save(patch: Partial<Prefs>) {
    if (!prefs) return;
    const before = prefs, next = { ...prefs, ...patch };
    setPrefs(next);
    const { data, error } = await db.from('private_call_prefs').upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).select('user_id');
    if (error || (data ?? []).length !== 1) { setPrefs(before); toast.error(tx('That could not be saved. Please try again.')); }
  }
  const who: [Prefs['who_can_call'], string][] = [
    ['messaging', tx('Everyone who can message me')], ['following', tx('People I follow')], ['mutual', tx('Mutual followers')],
    ['accepted', tx('Accepted conversations')], ['nobody', tx('Nobody')],
  ];
  const switches: [keyof Omit<Prefs, 'who_can_call'>, string, string][] = [
    ['allow_voice', tx('Incoming voice calls'), tx('Let the people chosen above call you by voice.')],
    ['allow_video', tx('Incoming video calls'), tx('Let the people chosen above call you by video.')],
    ['allow_group', tx('Group call invitations'), tx('Let members of your group chats ring you for a group call.')],
    ['silence_calls', tx('Silence incoming calls'), tx('Calls do not ring or pop up. They appear as missed calls.')],
    ['missed_call_notices', tx('Missed-call notices'), tx('Tell me when I missed a call.')],
  ];
  return <div className="rounded-xl bg-card p-4" data-testid="call-privacy">
    <p className="text-sm font-bold">{tx('Calls')}</p>
    <p className="mt-0.5 text-xs text-muted-foreground">{tx('Private voice and video calls in Chat are for verified members. People you have blocked can never call you or reach you through a group call.')}</p>
    {failed && <p className="mt-3 text-sm text-destructive">{tx('Your calling choices could not be loaded. Please try again.')}</p>}
    {prefs && <>
      <fieldset className="mt-3">
        <legend className="text-xs font-bold text-muted-foreground">{tx('Who can call me')}</legend>
        <div role="radiogroup" aria-label={tx('Who can call me')} className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
          {who.map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={prefs.who_can_call === value} onClick={() => void save({ who_can_call: value })}
            className={`min-h-11 rounded-lg border px-3 text-left text-sm ${prefs.who_can_call === value ? 'border-gold bg-gold/10 font-semibold' : 'border-border'}`}>{label}</button>)}
        </div>
      </fieldset>
      <div className="mt-3 divide-y divide-border rounded-lg border border-border">
        {switches.map(([key, label, help]) => <button key={key} type="button" role="switch" aria-checked={prefs[key]} onClick={() => void save({ [key]: !prefs[key] })} className="flex min-h-11 w-full items-start justify-between gap-3 p-3 text-left">
          <span className="min-w-0 flex-1"><span className="block text-sm">{label}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{help}</span></span>
          <span className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition ${prefs[key] ? 'bg-primary' : 'bg-muted-foreground/30'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${prefs[key] ? 'left-[18px]' : 'left-0.5'}`} /></span>
        </button>)}
      </div>
    </>}
  </div>;
}
