import { useEffect, useState } from "react";
import { Globe, Lock, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useActivityHistory } from "@/hooks/useActivityHistory";
import { useAccountSyncStatus } from "@/hooks/useAccountSync";
import { readSynced, writeSynced } from "@/lib/accountSync";
import { normalizeHistory } from "@/lib/activityHistory";
import { FLEX_CATEGORY_CHOICES, MAX_FLEX_CATEGORIES, normalizeFlex, toggleFlexCategory, type FlexPreferences } from "@/lib/flexPreferences";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/** The member's usual Flex Live starting choices. They fill in the start screen; every safeguard stays with the server. */
export function FlexPreferencesSection({ userId }: { userId: string }) {
  useTxLanguage();
  const { history, ready, save } = useActivityHistory(userId);
  const syncStatus = useAccountSyncStatus();
  const [draft, setDraft] = useState<FlexPreferences>(() => normalizeFlex(null));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (ready) setDraft(normalizeFlex(history.flex)); }, [ready, history.flex]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(normalizeFlex(history.flex));

  async function persist() {
    if (busy || !ready) return;
    setBusy(true); setFailed(false);
    const next = normalizeHistory({ ...history, flex: draft });
    try {
      if (await writeSynced(supabase, userId, "activity", next) !== "ok") throw new Error("save");
      const answer = await readSynced(supabase, userId, "activity");
      if (answer.status !== "ok" || JSON.stringify(normalizeFlex(normalizeHistory(answer.payload).flex)) !== JSON.stringify(draft)) throw new Error("readback");
      save(next);
      toast.success(tx("Flex Live preferences saved"));
    } catch { setFailed(true); toast.error(tx("Your preferences could not be saved. Please try again.")); }
    finally { setBusy(false); }
  }

  if (!ready) return <p role="status" className="py-4 text-sm text-muted-foreground">{tx("Loading…")}</p>;
  const audience = (value: FlexPreferences["audience"], label: string, Icon: typeof Globe) => (
    <button type="button" aria-pressed={draft.audience === value} disabled={busy} onClick={() => setDraft((p) => ({ ...p, audience: value }))}
      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-bold ${draft.audience === value ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />{label}
    </button>
  );
  return (
    <section aria-label={tx("Flex Live preferences")} className="space-y-4">
      <div className="pb-panel p-4">
        <div className="flex items-start gap-3"><Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" /><div><h2 className="text-lg font-bold">{tx("Flex Live preferences")}</h2><p className="mt-1 text-sm text-muted-foreground">{tx("These choices fill in the Flex Live start screen on every device. You can still change them each time you go live.")}</p></div></div>
      </div>
      <div className="pb-panel space-y-3 p-4">
        <h3 className="text-sm font-bold">{tx("Usually start as")}</h3>
        <div className="grid grid-cols-2 gap-2">{audience("public", tx("Public"), Globe)}{audience("private", tx("Private"), Lock)}</div>
      </div>
      <div className="pb-panel space-y-3 p-4">
        <div><h3 className="text-sm font-bold">{tx("Usual categories")}</h3><p className="text-xs text-muted-foreground">{tx("Choose up to {{label}}.", { label: MAX_FLEX_CATEGORIES })}</p></div>
        <div className="flex flex-wrap gap-1.5">
          {FLEX_CATEGORY_CHOICES.map((t) => {
            const on = draft.categories.includes(t.value);
            return <button key={t.value} type="button" aria-pressed={on} disabled={busy || (!on && draft.categories.length >= MAX_FLEX_CATEGORIES)} onClick={() => setDraft((p) => toggleFlexCategory(p, t.value))}
              className={`min-h-9 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${on ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{t.emoji} {t.label}</button>;
          })}
        </div>
      </div>
      <div className="pb-panel px-4">
        <label className="flex min-h-16 items-center justify-between gap-4 py-3"><span><span className="block text-sm font-semibold">{tx("Mature language warning (18+) on by default")}</span><span className="block text-xs text-muted-foreground">{tx("Viewers see a warning before they join.")}</span></span><Switch aria-label={tx("Mature language warning (18+) on by default")} checked={draft.matureWarning} disabled={busy} onCheckedChange={(matureWarning) => setDraft((p) => ({ ...p, matureWarning }))} /></label>
      </div>
      <p className="text-xs text-muted-foreground">{tx("Invitations, who may watch, camera and microphone permission, blocking and age checks are not changed by these choices.")}</p>
      {failed && <p role="alert" className="text-sm text-destructive">{tx("Your preferences could not be saved. Please try again.")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p role="status" className="text-xs text-muted-foreground">{syncStatus === "on" ? tx("Private to your account") : tx("Account saving is unavailable right now.")}</p><Button disabled={busy || !dirty} onClick={() => void persist()}><Save className="h-4 w-4" />{busy ? tx("Saving…") : tx("Save preferences")}</Button></div>
    </section>
  );
}
