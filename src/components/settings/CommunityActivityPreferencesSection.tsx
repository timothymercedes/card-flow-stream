import { useEffect, useState } from "react";
import { Save, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useActivityHistory } from "@/hooks/useActivityHistory";
import { useAccountSyncStatus } from "@/hooks/useAccountSync";
import { readSynced, writeSynced } from "@/lib/accountSync";
import { normalizeHistory } from "@/lib/activityHistory";
import { COMMUNITY_ACTIVITY_KINDS, COMMUNITY_ACTIVITY_LABELS, normalizeCommunityActivity, type CommunityActivityPreferences } from "@/lib/communityActivity";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/** Account-wide master switch and one switch per public activity family. Saving never changes the underlying item. */
export function CommunityActivityPreferencesSection({ userId }: { userId: string }) {
  useTxLanguage();
  const { history, ready, save } = useActivityHistory(userId);
  const syncStatus = useAccountSyncStatus();
  const [draft, setDraft] = useState<CommunityActivityPreferences>(() => normalizeCommunityActivity(null));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (ready) setDraft(normalizeCommunityActivity(history.communityActivity)); }, [ready, history.communityActivity]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(normalizeCommunityActivity(history.communityActivity));

  async function persist() {
    if (busy || !ready) return;
    setBusy(true); setFailed(false);
    const next = normalizeHistory({ ...history, communityActivity: draft });
    try {
      if (await writeSynced(supabase, userId, "activity", next) !== "ok") throw new Error("save");
      const answer = await readSynced(supabase, userId, "activity");
      if (answer.status !== "ok" || JSON.stringify(normalizeCommunityActivity(normalizeHistory(answer.payload).communityActivity)) !== JSON.stringify(draft)) throw new Error("readback");
      save(next);
      window.dispatchEvent(new Event("community-posts-changed"));
      toast.success(tx("Community activity sharing saved"));
    } catch { setFailed(true); toast.error(tx("Your preferences could not be saved. Please try again.")); }
    finally { setBusy(false); }
  }

  if (!ready) return <p role="status" className="py-4 text-sm text-muted-foreground">{tx("Loading…")}</p>;
  return (
    <section aria-label={tx("Community activity sharing")} className="space-y-4">
      <div className="pb-panel p-4">
        <div className="flex items-start gap-3"><Share2 className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" /><div><h2 className="text-lg font-bold">{tx("Community activity sharing")}</h2><p className="mt-1 text-sm text-muted-foreground">{tx("Choose which eligible public activities can become Community posts. Private items and financial details are never shared.")}</p></div></div>
      </div>
      <div className="pb-panel divide-y divide-border px-4">
        <label className="flex min-h-16 items-center justify-between gap-4 py-3"><span><span className="block text-sm font-semibold">{tx("Share automatic activity")}</span><span className="block text-xs text-muted-foreground">{tx("Turning this off hides your automatic activity posts without changing your Vault, shows, store or other activity.")}</span></span><Switch aria-label={tx("Share automatic activity")} checked={draft.enabled} disabled={busy} onCheckedChange={enabled => setDraft(current => ({ ...current, enabled }))} /></label>
        {COMMUNITY_ACTIVITY_KINDS.map(kind => <label key={kind} className="flex min-h-14 items-center justify-between gap-4 py-3"><span className="text-sm font-semibold">{tx(COMMUNITY_ACTIVITY_LABELS[kind])}</span><Switch aria-label={tx(COMMUNITY_ACTIVITY_LABELS[kind])} checked={draft.kinds[kind]} disabled={busy || !draft.enabled} onCheckedChange={on => setDraft(current => ({ ...current, kinds: { ...current.kinds, [kind]: on } }))} /></label>)}
      </div>
      <p className="text-xs text-muted-foreground">{tx("You can also delete an automatic post by itself. Deleting the post does not undo the activity.")}</p>
      {failed && <p role="alert" className="text-sm text-destructive">{tx("Your preferences could not be saved. Please try again.")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p role="status" className="text-xs text-muted-foreground">{syncStatus === "on" ? tx("Private to your account") : tx("Account saving is unavailable right now.")}</p><Button disabled={busy || !dirty} onClick={() => void persist()}><Save className="h-4 w-4" />{busy ? tx("Saving…") : tx("Save preferences")}</Button></div>
    </section>
  );
}
