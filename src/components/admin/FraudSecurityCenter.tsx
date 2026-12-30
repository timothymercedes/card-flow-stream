import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ShieldAlert, RefreshCw } from "lucide-react";
import { getRiskQueueFn } from "@/lib/trustSafety.functions";
import { RiskBadge } from "./RiskBadge";
import { UserActivityDrawer } from "./UserActivityDrawer";
import { TrustReviewQueues } from "./TrustReviewQueues";
import { PromotionAbusePanel } from "./PromotionAbusePanel";
import { PayoutHoldsPanel } from "./PayoutHoldsPanel";
import { PayoutLocksPanel } from "./PayoutLocksPanel";
import { SecurityAlertsPanel } from "./SecurityAlertsPanel";
import { MgmtSection } from "./ManagementKit";
import { TwoStepRecoveryCard } from "./TwoStepRecoveryCard";
import { useManagementAttention } from "@/hooks/useManagementAttention";

type Queue = Awaited<ReturnType<typeof getRiskQueueFn>>;

export function FraudSecurityCenter() {
  const load = useServerFn(getRiskQueueFn);
  const [data, setData] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tier, setTier] = useState<"all" | "high" | "medium" | "low">("all");
  const [open, setOpen] = useState<string | null>(null);

  const refresh = () => { setError(null); load().then(setData, (e) => setError(e instanceof Error ? e.message : "Couldn't load")); };
  useEffect(refresh, [load]);

  const users = (data?.users ?? []).filter((u) => tier === "all" || u.tier === tier);
  const count = (t: string) => (data?.users ?? []).filter((u) => u.tier === t).length;
  const attention = useManagementAttention();
  const alertItem = attention.items.find((i) => i.key === "fraud_security");
  const alertCount = alertItem ? alertItem.count : undefined;
  const names = new Map((data?.users ?? []).map((u) => [u.userId, u.username]));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold"><ShieldAlert className="h-4 w-4" /> Fraud & Security</p>
          <p className="text-[11px] text-muted-foreground">Scores 0–100 from flags, reports, disputes and holds. Old signals fade; verification and deliveries lower risk. Nothing here bans anyone automatically.</p>
        </div>
        <button onClick={refresh} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-muted px-3 py-1.5 text-[11px] font-bold"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
      </div>
      <MgmtSection id="security-alerts" title="Security alerts" about="Investigations and routine device alerts, by account" count={alertCount} tone="urgent" defaultOpen><SecurityAlertsPanel /></MgmtSection>
      <MgmtSection id="trust-reviews" title="Listing reviews and appeals" about="Listings waiting for a decision and member appeals"><TrustReviewQueues /></MgmtSection>
      <MgmtSection id="payout-holds" title="Payout holds" about="Withdrawals paused for review"><div className="space-y-4"><PayoutHoldsPanel /><PayoutLocksPanel /></div></MgmtSection>
      <MgmtSection id="two-step-recovery" title="Lost authenticator recovery" about="Owner only: reset a member's two-step verification after an identity check"><TwoStepRecoveryCard /></MgmtSection>
      <MgmtSection id="promotion-abuse" title="Promotion review" about="Enrollments, linked accounts and alerts"><PromotionAbusePanel /></MgmtSection>
      {error && <p className="rounded-lg bg-destructive/15 p-2 text-xs text-destructive">{error}</p>}
      {!data && !error && <p className="py-8 text-center text-xs text-muted-foreground">Loading risk queue…</p>}
      {data && (
        <>
          <MgmtSection id="risk-queue" title="Member risk queue" about={tier === "all" ? "Scores from flags, reports, disputes and holds" : `Showing ${tier} risk`} count={(data.users ?? []).length}>
          <div className="grid grid-cols-3 gap-2">
            {(["high", "medium", "low"] as const).map((t) => (
              <button key={t} onClick={() => setTier(tier === t ? "all" : t)} className={`rounded-xl p-3 text-center ring-1 ${tier === t ? "ring-primary bg-primary/10" : "ring-border bg-card"}`}>
                <p className="text-xl font-black">{count(t)}</p><p className="text-[10px] font-bold uppercase text-muted-foreground">{t} risk</p>
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {users.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No members with risk signals.</p>}
            <PagedRecords rows={users} as="div" label="members">{(page) => page.map((u) => (
              <div key={u.userId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-card p-2.5 ring-1 ring-border">
                <div className="min-w-0">
                  <Link to="/@{$username}" params={{ username: u.username }} className="block truncate text-xs font-bold hover:text-primary">@{u.username}</Link>
                  <p className="truncate text-[10px] text-muted-foreground">{Object.entries(u.factors).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ") || "no active signals"}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <RiskBadge score={u.score} tier={u.tier} />
                  <button onClick={() => setOpen(u.userId)} className="rounded-lg bg-muted px-3 py-1 text-[10px] font-bold">Activity</button>
                </div>
              </div>
            ))}</PagedRecords>
          </div>
          </MgmtSection>
          <MgmtSection id="fraud-flags" title="Open fraud flags" count={data.flags.length} tone="urgent"><div className="space-y-2">
            {data.flags.length === 0 && <p className="text-xs text-muted-foreground">None.</p>}
            <PagedRecords rows={data.flags} as="div" label="flags">{(page) => page.map((f: any) => (
              <div key={f.id} className="rounded-xl bg-card p-2.5 text-xs ring-1 ring-border">
                <b>{f.flag_type.replace(/_/g, " ")}</b> · {f.severity} · <button onClick={() => setOpen(f.user_id)} className="font-bold text-primary">@{names.get(f.user_id) ?? f.user_id.slice(0, 8)}</button>
                <span className="ml-1 text-muted-foreground">{new Date(f.created_at).toLocaleDateString()}</span>
              </div>
            ))}</PagedRecords>
          </div></MgmtSection>
          <MgmtSection id="temporary-holds" title="Active temporary holds" count={data.holds.length}><div className="space-y-2">
            {data.holds.length === 0 && <p className="text-xs text-muted-foreground">None.</p>}
            <PagedRecords rows={data.holds} as="div" label="holds">{(page) => page.map((h: any) => (
              <div key={h.id} className="rounded-xl bg-card p-2.5 text-xs ring-1 ring-border">
                <button onClick={() => setOpen(h.user_id)} className="font-bold text-primary">@{names.get(h.user_id) ?? h.user_id.slice(0, 8)}</button> · {h.source} · <span className="text-muted-foreground">{h.reason}</span>
              </div>
            ))}</PagedRecords>
          </div></MgmtSection>
        </>
      )}
      <UserActivityDrawer userId={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
