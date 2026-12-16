import { BadgeCheck, Crown, Gem, LifeBuoy, Shield, ShieldCheck, Star, Store } from "lucide-react";
import { EarlyMemberPill } from "@/components/EarlyMemberMark";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type ProfileBadge = { badge: string; label: string; tier: string };

const ICON: Record<string, typeof Crown> = {
  owner: Crown, admin: ShieldCheck, moderator: Shield, support: LifeBuoy,
  verified: BadgeCheck, approved_seller: Store, trusted_seller: Star,
  founder_diamond: Gem, founder_gold: Gem, founder_silver: Gem, founder_legendary: Gem,
};

const HINT: Record<string, string> = {
  owner: "PullBid Live founder", admin: "PullBid Live administrator", moderator: "PullBid Live moderator",
  support: "PullBid Live support team", verified: "Identity verified — this alone is not a seller rating",
  approved_seller: "Approved to sell on PullBid Live",
  trusted_seller: "Earned: 25+ delivered orders, 95%+ fulfillment, low cancellations, no open disputes",
  founder_diamond: "One of the first 100 Founding Members", founder_gold: "One of the first 500 Founding Members", founder_silver: "One of the first 1,000 Founding Members",
  founder_legendary: "Legendary Founder, named personally by the Owner",
};

const CLS: Record<string, string> = {
  owner: "bg-amber-500/15 text-amber-600 ring-amber-500/40 dark:text-amber-300",
  admin: "bg-red-500/15 text-red-600 ring-red-500/40 dark:text-red-300",
  moderator: "bg-violet-500/15 text-violet-600 ring-violet-500/40 dark:text-violet-300",
  support: "bg-sky-500/15 text-sky-600 ring-sky-500/40 dark:text-sky-300",
  verified: "bg-blue-500/15 text-blue-600 ring-blue-500/40 dark:text-blue-300",
  approved_seller: "bg-emerald-500/15 text-emerald-600 ring-emerald-500/40 dark:text-emerald-300",
  trusted_seller: "bg-yellow-400/20 text-yellow-700 ring-yellow-500/50 dark:text-yellow-300",
  founder_diamond: "bg-cyan-500/15 text-cyan-700 ring-cyan-500/40 dark:text-cyan-200",
  founder_gold: "bg-amber-500/15 text-amber-700 ring-amber-500/50 dark:text-amber-300",
  founder_silver: "bg-slate-400/20 text-slate-700 ring-slate-400/50 dark:text-slate-200",
  founder_legendary: "bg-fuchsia-500/15 text-fuchsia-700 ring-fuchsia-500/40 dark:text-fuchsia-200",
};

export function profileBadgesQuery(userId: string) {
  return {
    queryKey: ["profile-badges", userId],
    queryFn: async (): Promise<ProfileBadge[]> => {
      const { data, error } = await supabase.rpc("get_profile_badges", { _user_id: userId });
      if (error) return [];
      return (data ?? []) as ProfileBadge[];
    },
    staleTime: 60_000,
  };
}

/** Staff role, Verified, Approved Seller and Trusted Seller — three seller statuses stay separate. */
export function ProfileBadges({ userId, className = "" }: { userId: string | null | undefined; className?: string }) {
  const { data } = useQuery({ ...profileBadgesQuery(userId ?? ""), enabled: !!userId });
  if (!data?.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label="Profile badges">
      {data.map((b) => {
        // The Early Member badge is drawn by its own component: emblem, permanent number and a description on tap.
        if (b.tier === "early_member") return <EarlyMemberPill key={b.badge} userId={userId} />;
        const Icon = ICON[b.badge] ?? BadgeCheck;
        return (
          <span key={b.badge} title={HINT[b.badge] ?? b.label}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${CLS[b.badge] ?? CLS["verified"]}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> {b.label}
          </span>
        );
      })}
    </div>
  );
}
