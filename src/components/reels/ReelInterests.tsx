import { useCallback, useEffect, useState } from "react";
import { Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REEL_CATEGORY_GROUPS } from "@/lib/reelCategories";
import { readInterests, toggleInterest, writeInterests } from "@/lib/reelInterests";

const store = () => (typeof window === "undefined" ? null : window.localStorage);

/** The member's own Reel interests, kept on this device only. Empty until the page has loaded in the browser. */
export function useReelInterests(userId: string | undefined) {
  const [interests, setInterests] = useState<string[]>([]);
  useEffect(() => { setInterests(readInterests(store(), userId)); }, [userId]);
  const save = useCallback((next: readonly string[]) => setInterests(writeInterests(store(), userId, next)), [userId]);
  return { interests, save };
}

export function ReelInterestsDialog({ interests, onChange, onClose }: { interests: string[]; onChange: (next: string[]) => void; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[160] flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Your Reel interests" data-testid="reel-interests" onClick={(e) => e.stopPropagation()} className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-card pb-[env(safe-area-inset-bottom)] ring-1 ring-border sm:rounded-2xl">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 border-b border-border p-4">
          <div className="min-w-0">
            <h2 className="text-base font-black">Your interests</h2>
            <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /><span>Optional and private. Your choices stay on this device, never appear on your profile, are never shown to other members and are only used to order your own For You feed.</span></p>
          </div>
          <button type="button" aria-label="Close interests" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {REEL_CATEGORY_GROUPS.map((group) => (
            <fieldset key={group.key} className="min-w-0">
              <legend className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-muted-foreground">{group.label}{group.sensitive && <Lock className="h-3 w-3" aria-label="Kept private" />}</legend>
              <div className="flex flex-wrap gap-2">
                {group.categories.map((c) => {
                  const on = interests.includes(c.key);
                  return <button key={c.key} type="button" aria-pressed={on} onClick={() => onChange(toggleInterest(interests, c.key))} className={`min-h-11 rounded-full px-4 text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{c.label}</button>;
                })}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-border p-3">
          <p aria-live="polite" className="truncate text-xs text-muted-foreground">{interests.length ? `${interests.length} chosen` : "None chosen: For You shows a mix"}</p>
          <Button type="button" variant="ghost" size="sm" disabled={!interests.length} onClick={() => onChange([])}>Clear all</Button>
          <Button type="button" size="sm" onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  );
}
