import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DepartmentInterestPicker } from "@/components/DepartmentInterestPicker";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { hasExplored, readSeen, showPersonalizeBanner, withVisit } from "@/lib/onboardingBanner";
import { tx } from "@/lib/phase2Text";

/**
 * The compact black-and-gold banner under the Home header. It never opens anything on its own: the
 * personalization window opens only from its link. X, or saving preferences, removes it on every device
 * because the choice is kept on the member's account.
 */
export function PersonalizeBanner() {
  const { user, profile } = useAuth();
  const [explored, setExplored] = useState(false);
  const [gone, setGone] = useState(false);
  const [open, setOpen] = useState(false);
  const createdAt = (profile as { created_at?: string } | null)?.created_at ?? user?.created_at;
  useEffect(() => { setGone(false); setOpen(false); }, [user?.id]);
  // Home itself counts as a page opened; the shell records it after this runs, so it is included here.
  useEffect(() => { setExplored(hasExplored(withVisit(readSeen(window.localStorage), "/").length, createdAt, Date.now())); }, [createdAt]);

  const show = showPersonalizeBanner({ signedIn: !!user, profileLoaded: !!profile, dismissedOrSaved: gone || profile?.onboarding_completed === true, explored });
  if (!show && !open) return null;

  async function dismiss() {
    if (!user) return;
    setGone(true);
    const { error } = await supabase.from("profiles").update({ onboarding_completed: true }).eq("id", user.id);
    if (error) { setGone(false); toast.error(tx("That could not be saved. Please try again.")); return; }
    window.dispatchEvent(new Event("pb:profile-changed"));
  }

  return (
    <>
      {show && (
        <div className="mx-auto w-full max-w-7xl px-4 pb-3 lg:px-6">
          <div role="region" aria-label={tx("Personalize your experience")} data-testid="personalize-banner"
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border border-gold/50 bg-black px-3 py-2 text-white">
            <Sparkles className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
            <p className="min-w-0 text-sm">
              <span className="font-bold">{tx("Make PullBid Live yours!")}</span>{" "}
              <button type="button" onClick={() => setOpen(true)} className="font-semibold text-gold underline underline-offset-2 hover:opacity-90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold">
                {tx("Personalize your experience")}
              </button>
            </p>
            <button type="button" onClick={() => void dismiss()} aria-label={tx("Dismiss")} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogTitle className="sr-only">{tx("Personalize your experience")}</DialogTitle>
          <DialogDescription className="sr-only">{tx("Choose your interests. You can change these anytime.")}</DialogDescription>
          <DepartmentInterestPicker detailed completes onSkip={() => setOpen(false)} onDone={() => { setOpen(false); setGone(true); window.dispatchEvent(new Event("pb:profile-changed")); }} />
        </DialogContent>
      </Dialog>
    </>
  );
}
