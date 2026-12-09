import { useCallback, useEffect, useState } from "react";
import { MoonStar } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { dndIsOn, dndSince, dndTurnOff, dndTurnOn, type QuietPrefs } from "@/lib/doNotDisturb";
import { tx } from "@/lib/phase2Text";

/** One switch that pauses push, email and text alerts. `onChanged` lets the page reload the quiet-hours form below it. */
export function DoNotDisturbCard({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const [prefs, setPrefs] = useState<QuietPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("notification_preferences").select("quiet_start, quiet_end, event_prefs").eq("user_id", userId).maybeSingle();
    if (error) { setFailed(true); return; }
    setFailed(false);
    setPrefs({ quiet_start: data?.quiet_start ?? null, quiet_end: data?.quiet_end ?? null, event_prefs: (data?.event_prefs as Record<string, unknown> | null) ?? null });
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function set(on: boolean) {
    if (!prefs || busy) return;
    setBusy(true);
    // Read again first so a change made in the form below is never overwritten with an older copy.
    const fresh = await supabase.from("notification_preferences").select("quiet_start, quiet_end, event_prefs").eq("user_id", userId).maybeSingle();
    const base: QuietPrefs = fresh.error ? prefs : { quiet_start: fresh.data?.quiet_start ?? null, quiet_end: fresh.data?.quiet_end ?? null, event_prefs: (fresh.data?.event_prefs as Record<string, unknown> | null) ?? null };
    const patch = on ? dndTurnOn(base, new Date().toISOString()) : dndTurnOff(base);
    const { error } = await supabase.from("notification_preferences").upsert({ user_id: userId, ...patch } as never, { onConflict: "user_id" });
    setBusy(false);
    if (error) { toast.error(tx("Do Not Disturb could not be changed. Please try again.")); return; }
    setPrefs({ ...base, ...patch });
    toast.success(on ? tx("Do Not Disturb is on") : tx("Do Not Disturb is off"));
    onChanged();
  }

  const on = prefs ? dndIsOn(prefs) : false;
  const since = prefs ? dndSince(prefs) : null;
  return (
    <section className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
      <div className="flex min-w-0 items-start gap-3">
        <MoonStar className={`mt-0.5 size-5 shrink-0 ${on ? "text-gold" : "text-muted-foreground"}`} aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-sm font-bold">{tx("Do Not Disturb")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {failed ? tx("Your Do Not Disturb setting could not be loaded right now.")
              : on ? tx("On. Push, email and text alerts are paused. Notices still collect here, and your own quiet hours return when you switch this off.")
                : tx("Pause push, email and text alerts until you switch this off. Notices still collect here.")}
          </p>
          {on && since && <p className="mt-1 text-[11px] text-muted-foreground">{tx("Since {{date}}", { date: new Date(since).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) })}</p>}
        </div>
      </div>
      <Switch aria-label={tx("Do Not Disturb")} checked={on} disabled={!prefs || busy || failed} onCheckedChange={(v) => void set(v)} />
    </section>
  );
}
