import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { Shield, ShieldCheck, ShieldAlert, TrendingUp, Lock } from "lucide-react";
import { PAYOUT_TIERS, releaseRule } from "@/lib/payoutTiers";

export type TrustTier = "new" | "bronze" | "silver" | "gold" | "platinum" | "diamond";

const COLORS: Record<string, string> = {
  new: "text-muted-foreground", bronze: "text-amber-600", silver: "text-zinc-400", gold: "text-amber-400",
};
// Single source: src/lib/payoutTiers.ts (matches the database schedule).
const TIERS = PAYOUT_TIERS.map((t) => ({ tier: t.key as TrustTier, min: t.min, pct: t.pct, label: t.label, color: COLORS[t.key] }));

export function TrustTierCard({
  tier,
  deliveries,
  instantPct,
  frozen,
  manualOverride,
  fullRelease = false,
}: {
  tier: TrustTier;
  deliveries: number;
  instantPct: number;
  frozen?: boolean;
  manualOverride?: boolean;
  /** The database gives every seller the whole order after delivery; the steps by deliveries no longer apply. */
  fullRelease?: boolean;
}) {
  useTxLanguage();
  const rule = releaseRule(fullRelease, instantPct);
  const cur = [...TIERS].reverse().find((t) => deliveries >= t.min) ?? TIERS[0];
  const next = TIERS.find((t) => t.min > deliveries);
  const progress = next ? Math.min(100, ((deliveries - cur.min) / (next.min - cur.min)) * 100) : 100;

  const Icon = frozen ? Lock : tier === "platinum" ? ShieldCheck : tier === "new" ? Shield : ShieldCheck;

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 ${frozen ? "text-destructive" : cur.color}`} />
          <div>
            <p className="text-[10px] uppercase text-muted-foreground">{tx("Trust level")}</p>
            <p className={`text-base font-bold ${frozen ? "text-destructive" : cur.color}`}>
              {tx(frozen ? "Frozen" : cur.label)}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] uppercase text-muted-foreground">{tx("Payout release")}</p>
          <p className="text-base font-bold text-primary">
            {frozen ? "0%" : `${instantPct}%`}
            {manualOverride && !frozen && <span className="ml-1 text-[10px] text-amber-500">{tx("(adjusted)")}</span>}
          </p>
        </div>
      </div>

      {!frozen && (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{tx("{{count}} delivered", { count: deliveries })}</span>
            {rule === "full" ? (
              <span>{tx("Whole order after delivery")}</span>
            ) : rule === "reduced" ? (
              <span>{tx(manualOverride ? "Reduced while under review" : "Temporarily reduced")}</span>
            ) : next ? (
              <span className="inline-flex items-center gap-1">
                <TrendingUp className="h-3 w-3" />
                {tx("{{count}} to {{tier}} ({{percent}}%)", { count: next.min - deliveries, tier: tx(next.label), percent: next.pct })}
              </span>
            ) : (
              <span>{tx("Top tier reached")}</span>
            )}
          </div>
          {rule === "tiers" && <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>}
        </div>
      )}

      {frozen && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{tx("Account is frozen by platform review. Payouts are paused. Contact support.")}</span>
        </div>
      )}
    </div>
  );
}
