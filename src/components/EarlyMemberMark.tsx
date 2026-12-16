import { useEffect, useState } from "react";
import { Award, Crown, Gem, Shield, Star } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EARLY_PERMANENCE, EARLY_TIERS, earlyLabel, loadEarlyBadge, peekEarlyBadge, type EarlyBadge, type EarlyTier } from "@/lib/earlyMembers";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

const ICON: Record<EarlyTier, typeof Gem> = { original_50: Gem, pioneer_100: Crown, elite_200: Shield, first_500: Award, first_1000: Star };
/** Emblem colours chosen to read on light, dark and personalized backgrounds: a tinted disc, a ring and a strong icon. */
const TONE: Record<EarlyTier, string> = {
  original_50: "bg-purple-500/20 text-purple-600 ring-purple-500/60 dark:text-purple-300",
  pioneer_100: "bg-amber-400/25 text-amber-600 ring-amber-500/70 dark:text-amber-300",
  elite_200: "bg-slate-300/30 text-slate-600 ring-slate-400/80 dark:text-slate-100",
  first_500: "bg-orange-700/20 text-orange-800 ring-orange-700/60 dark:text-orange-300",
  first_1000: "bg-zinc-400/25 text-zinc-600 ring-zinc-400/70 dark:text-zinc-200",
};

export function useEarlyBadge(userId: string | null | undefined): EarlyBadge | null {
  const [badge, setBadge] = useState<EarlyBadge | null>(() => (userId ? peekEarlyBadge(userId) ?? null : null));
  useEffect(() => {
    if (!userId) { setBadge(null); return; }
    let live = true;
    void loadEarlyBadge(userId).then((b) => { if (live) setBadge(b); });
    return () => { live = false; };
  }, [userId]);
  return badge;
}

function About({ badge }: { badge: EarlyBadge }) {
  const t = EARLY_TIERS[badge.tier], Icon = ICON[badge.tier];
  return (
    <div className="space-y-1.5 text-sm">
      <p className="flex items-center gap-2 font-black"><span className={`inline-flex h-7 w-7 items-center justify-center rounded-full ring-1 ${TONE[badge.tier]}`}><Icon className="h-4 w-4" aria-hidden /></span>{earlyLabel(badge)}</p>
      <p>{t.about} Member #{badge.memberNo} of the PullBid Live Early Member Collection (members #{t.from.toLocaleString()}–{t.to.toLocaleString()}).</p>
      <p className="text-xs text-muted-foreground">{EARLY_PERMANENCE}</p>
    </div>
  );
}

/**
 * The compact Early Member emblem shown beside a member's name (posts, comments, live chat, Reels, stores, listings, people search).
 * Tapping it explains the badge. `interactive={false}` is for names that already sit inside a link, where it is a plain emblem.
 */
export function EarlyMemberMark({ userId, interactive = true, className = "" }: { userId: string | null | undefined; interactive?: boolean; className?: string }) {
  const badge = useEarlyBadge(userId);
  if (!badge) return null;
  const Icon = ICON[badge.tier], label = earlyLabel(badge);
  const emblem = <span className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full ring-1 ${TONE[badge.tier]} ${className}`} data-testid="early-member-mark"><Icon className="h-3 w-3" aria-hidden /></span>;
  if (!interactive) return <span role="img" aria-label={`Early Member: ${label}`} title={label} className="inline-flex shrink-0">{emblem}</span>;
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" aria-label={`Early Member: ${label}. About this badge`} title={label} onClick={(e) => e.stopPropagation()} className="inline-flex shrink-0 rounded-full align-middle focus-visible:outline-2 focus-visible:outline-primary">{emblem}</button></PopoverTrigger>
      <PopoverContent className="w-72" onClick={(e) => e.stopPropagation()}><About badge={badge} /></PopoverContent>
    </Popover>
  );
}

/** The full badge for profile headers: emblem, classification and permanent number; tapping it explains the badge. */
export function EarlyMemberPill({ userId }: { userId: string | null | undefined }) {
  const badge = useEarlyBadge(userId);
  if (!badge) return null;
  const Icon = ICON[badge.tier];
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" aria-label={`${earlyLabel(badge)}. About this badge`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 focus-visible:outline-2 focus-visible:outline-primary ${TONE[badge.tier]}`} data-testid="early-member-pill"><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> {earlyLabel(badge)}</button></PopoverTrigger>
      <PopoverContent className="w-72"><About badge={badge} /></PopoverContent>
    </Popover>
  );
}

/** Once per signed-in session the member's own place is confirmed by the database, which decides alone whether a number is due. */
export function EarlyMemberClaim() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user?.id) return;
    const key = `pb:early-member-checked:${user.id}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* still ask once per page load */ }
    void (supabase.rpc as unknown as (fn: string) => Promise<unknown>)("early_member_check").then(() => undefined, () => undefined);
  }, [user?.id]);
  return null;
}
