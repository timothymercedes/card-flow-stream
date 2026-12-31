// The member's own Founder dashboard inside the Rewards Center. Shows only this member's number, referrals, earnings, notices and
// agreements. Hidden entirely while the program is closed and the member is not a founder, so nothing is advertised early.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, Gem, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { decideFounderAgreementFn, getMyFounderFn, openFounderCaseFn, requestFounderWithdrawalFn } from "@/lib/founderProgram.functions";
import { APPLICATION_STATUS_LABEL, founderReferralLink } from "@/lib/founderEnrollment";
import { DataTable, dateOnly, Empty, money, Section, Stat, StatusPill, TierPill, when } from "./founderUi";

const KIND: Record<string, string> = { accrual: "Earned", reversal: "Reversed", release: "Became available", withdrawal_request: "Withdrawal requested", withdrawal_paid: "Paid out", withdrawal_failed: "Payout failed, returned" };
const daysUntil = (s: string) => Math.max(0, Math.ceil((Date.parse(s) - Date.now()) / 86_400_000));

export function FounderPanel({ userId, standalone = false }: { userId: string; standalone?: boolean }) {
  const qc = useQueryClient();
  const load = useServerFn(getMyFounderFn), decide = useServerFn(decideFounderAgreementFn), withdraw = useServerFn(requestFounderWithdrawalFn), openCase = useServerFn(openFounderCaseFn);
  const q = useQuery({ queryKey: ["founder-me", userId], queryFn: () => load(), refetchInterval: 60_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["founder-me", userId] });
  const [amount, setAmount] = useState(""), [caseText, setCaseText] = useState("");
  const decideM = useMutation({ mutationFn: (v: { version: number; decision: "accepted" | "declined" }) => decide({ data: v }), onSuccess: () => { toast.success("Your answer was saved"); void refresh(); }, onError: (e) => toast.error(e.message) });
  const withdrawM = useMutation({ mutationFn: (cents: number) => withdraw({ data: { amountCents: cents, key: crypto.randomUUID() } }), onSuccess: (r) => { if (r.ok) { toast.success("Withdrawal requested"); setAmount(""); } else toast.error(r.message); void refresh(); }, onError: (e) => toast.error(e.message) });
  const caseM = useMutation({ mutationFn: (kind: "founder_dispute" | "reinstatement_request") => openCase({ data: { kind, summary: caseText } }), onSuccess: (r) => { if (r.ok) { toast.success("Sent to the PullBid Live team"); setCaseText(""); } else toast.error(r.message); void refresh(); }, onError: (e) => toast.error(e.message) });

  const d = q.data;
  if (!d || !d.installed) return null;
  const { program, agreements } = d;
  if (!d.founder) {
    // Nothing is advertised inside Rewards: only a member with an application, an invitation or an open program sees a pointer.
    const app = d.application;
    if (!standalone && !app && !program.enrollmentOpen) return null;
    return (
      <Section title="Founder Program" about={app ? `Your application: ${APPLICATION_STATUS_LABEL[app.status]}.` : program.enrollmentOpen ? "Applications are open. The Owner approves every Founder personally." : "You are not a Founder. Applications are closed right now."}>
        <Button asChild variant={app?.status === "invited" ? "default" : "outline"}><Link to="/founders/join"><Gem />{app?.status === "invited" ? "Open my invitation" : app ? "See my application" : "About the Founder Program"}</Link></Button>
      </Section>
    );
  }
  const f = d.founder, b = d.balances, p = d.progress, earning = f.status === "active" || f.status === "grace";
  const link = founderReferralLink(f.code);
  const share = async () => {
    const text = "Join me on PullBid Live. I may earn from PullBid Live if you buy or sell.";
    try { if (navigator.share) { await navigator.share({ title: "PullBid Live", text, url: link }); return; } } catch { return; }
    await navigator.clipboard.writeText(`${text} ${link}`).then(() => toast.success("Message and link copied"), () => toast.error("The link could not be copied. Select it and copy it by hand."));
  };
  const pending = agreements.upcoming.filter((v) => agreements.decisions[v.version]?.decision !== "accepted");
  const inForce = agreements.versions.find((v) => v.inForce) ?? null, needsCurrent = inForce && agreements.decisions[inForce.version]?.decision !== "accepted";
  const cents = Math.round(Number(amount) * 100);
  const ways = [
    { label: `${program.qualifyReferrals} new referrals with ${program.qualifyPurchasers} buyers`, value: Math.min(1, Math.min(p.newReferrals / program.qualifyReferrals, program.qualifyPurchasers ? p.purchasers / program.qualifyPurchasers : 1)), detail: `${p.newReferrals} referrals, ${p.purchasers} buyers` },
    { label: `${program.qualifySellers} referred sellers with a completed sale`, value: Math.min(1, p.sellers / program.qualifySellers), detail: `${p.sellers} sellers` },
    { label: `${money(program.qualifySalesCents)} in referred sales`, value: Math.min(1, p.salesCents / program.qualifySalesCents), detail: money(p.salesCents) },
  ];
  return (
    <div className="space-y-4" data-testid="founder-dashboard">
      <Section title={f.classification === "legendary" ? "Legendary Founder" : "Founder"} about={`Founder #${f.number} since ${dateOnly(f.joinedAt)}. Your number and referral link are permanent.`} actions={<div className="flex flex-wrap items-center gap-2">{f.recognition && !f.removed ? (f.classification === "legendary" ? <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-xs font-bold text-fuchsia-700 ring-1 ring-fuchsia-500/40 dark:text-fuchsia-200"><Gem className="h-3.5 w-3.5" aria-hidden />Legendary Founder</span> : <TierPill tier={f.tier} number={f.number} />) : null}{f.removed ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground ring-1 ring-border">Removed</span> : f.ownerSuspended ? <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-xs font-bold text-orange-700 ring-1 ring-orange-500/40 dark:text-orange-300">Suspended</span> : <StatusPill status={f.status} />}</div>}>
        {f.removed ? <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">You have been removed from the Founder Program. Your history and everything you earned before then are kept. You can dispute this below.</div>
          : f.ownerSuspended ? <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Your Founder participation is suspended, so new earnings are paused. Everything already earned is unchanged. You can respond below.</div> : null}
        {!earning ? (
          <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            {f.status === "fraud_hold" ? "Your earnings are under review. They keep adding up, and releases and withdrawals wait for the decision. You can respond below."
              : f.status === "terminated" ? `Your financial participation ended on ${when(f.statusSince)}. Your recognition, your history and everything you earned before then stay yours; legitimate amounts are still released and paid. You can ask to be reinstated below.`
              : `New earnings have been paused since ${when(f.ineligibleSince ?? f.statusSince)}. Everything earned before then is unchanged. Meeting the monthly requirement restarts earnings from that moment.${f.terminationEffectiveAt ? ` Unless you qualify first, financial participation ends on ${when(f.terminationEffectiveAt)}.` : ""}`}
          </div>
        ) : f.status === "grace" ? <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">This is a grace month: you keep earning. Missing the monthly requirement again pauses new earnings.</div> : null}
        {needsCurrent && inForce ? <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">The current Founder terms (version {inForce.version}) are not accepted, so new earnings are paused until you accept them below.</div> : null}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Available" value={money(b.availableCents)} tone="good" />
          <Stat label="Pending" value={money(b.pendingCents)} note={`Released ${program.holdDays} days after delivery and final reconciliation`} />
          <Stat label="This month" value={money(b.monthEarnedCents)} note={`${f.ownCap ? "Your limit" : "Limit"} ${money(program.monthlyCapCents)}, no rollover`} />
          <Stat label="Lifetime earned" value={money(b.lifetimeCents)} />
          <Stat label="Being paid" value={money(b.processingCents)} />
          <Stat label="Paid" value={money(b.paidCents)} />
          <Stat label="Reversed" value={money(b.reversedCents)} note="Refunds and chargebacks" />
          {b.owedCents > 0 ? <Stat label="Owed back" value={money(b.owedCents)} tone="bad" note="Repaid from future earnings" /> : <Stat label="Complimentary spins" value={program.spinsEnabled ? f.spinsGranted : "—"} note={program.spinsEnabled ? "Recorded on your account." : "Spins are switched off. Nothing can be used."} />}
        </div>
      </Section>

      {!f.removed ? (
        <Section title="Your referral link" about="This link is yours for good and keeps working if you change your username. Only the first valid referral ever counts for a member, and you cannot refer yourself.">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2"><Input readOnly value={link} aria-label="Your referral link" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("The link could not be copied. Select it and copy it by hand.")); }}><Copy />Copy Link</Button>
            <Button variant="outline" onClick={() => void share()}><Share2 />Share Link</Button></div>
          <p className="text-xs text-muted-foreground">Code {f.code}. {program.referralsEnabled ? "When you share it, say that you may earn from PullBid Live if the person buys or sells." : "Referral recording is not switched on yet, so sign-ups through this link are not counted until it is."}</p>
        </Section>
      ) : null}
      {f.agreementNote ? <Section title="Your individual agreement" about="Set by the Owner. Only the Owner can change it."><p className="whitespace-pre-wrap text-sm">{f.agreementNote}</p></Section> : null}

      <Section title="This month" about={`Eastern calendar month ${p.month.slice(0, 7)}. Any one of the three ways qualifies, together with a new converting referral in the last ${program.conversionDays} days.`} actions={<span className={`rounded-full px-2 py-0.5 text-xs font-bold ring-1 ${p.qualified ? "bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300" : "bg-muted text-muted-foreground ring-border"}`}>{p.qualified ? "Qualified" : "Not yet qualified"}</span>}>
        <div className="grid gap-3 sm:grid-cols-3">{ways.map((w) => <div key={w.label} className="rounded-xl border border-border p-3"><p className="text-sm font-semibold">{w.label}</p><Progress value={w.value * 100} className="mt-2" aria-label={w.label} /><p className="mt-1 text-xs text-muted-foreground">{w.detail}</p></div>)}</div>
        <p className="text-sm text-muted-foreground">{p.convertedRecently && p.newReferrals + p.purchasers + p.sellers > 0 ? "You have a recent converting referral." : `No new referral has bought or sold in the last ${program.conversionDays} days, so this month does not qualify yet.`}</p>
        {d.months.length ? <DataTable label="Past months" empty="" head={["Month", "New referrals", "Buyers", "Sellers", "Referred sales", "Result"]} rows={d.months.map((m) => [m.month.slice(0, 7), m.newReferrals, m.purchasers, m.sellers, money(m.salesCents), m.qualified ? "Qualified" : "Missed"])} /> : null}
      </Section>

      {d.notices.length ? <Section title="Notices"><ul className="space-y-2">{d.notices.slice(0, 12).map((x) => <li key={x.id} className="rounded-lg border border-border p-3 text-sm"><p>{x.body}</p><p className="mt-1 text-xs text-muted-foreground">{when(x.at)}{x.effectiveAt ? ` · effective ${when(x.effectiveAt)}` : ""}</p></li>)}</ul></Section> : null}

      <Section title="Founder terms" about="Changes are announced at least 30 days before they take effect and never reduce what you already earned.">
        {pending.map((v) => (
          <div key={v.version} className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <p className="text-sm font-bold">{v.title} (version {v.version}) takes effect {when(v.effectiveAt)} · {daysUntil(v.effectiveAt)} days left</p>
            <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm" tabIndex={0} aria-label={`Founder terms version ${v.version}`}>{v.body}</div>
            <p className="text-xs text-muted-foreground">{agreements.decisions[v.version]?.decision === "declined" ? "You declined this version. " : ""}Not accepting it pauses new earnings from the effective date; earnings until then and everything already earned are unaffected.</p>
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={decideM.isPending} onClick={() => decideM.mutate({ version: v.version, decision: "accepted" })}>Accept</Button><Button size="sm" variant="outline" disabled={decideM.isPending} onClick={() => decideM.mutate({ version: v.version, decision: "declined" })}>Decline</Button></div>
          </div>
        ))}
        {needsCurrent && inForce ? <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3 text-sm"><span className="min-w-0 flex-1">{inForce.title} (version {inForce.version}) is in force.</span><Button size="sm" disabled={decideM.isPending} onClick={() => decideM.mutate({ version: inForce.version, decision: "accepted" })}>Accept version {inForce.version}</Button></div> : null}
        <DataTable label="Your answers" empty="No terms have been published yet." head={["Version", "Title", "Effective", "Your answer", "When"]} rows={agreements.versions.map((v) => [v.version, v.title, when(v.effectiveAt), agreements.decisions[v.version]?.decision === "accepted" ? "Accepted" : agreements.decisions[v.version]?.decision === "declined" ? "Declined" : "No answer", when(agreements.decisions[v.version]?.decidedAt)])} />
      </Section>

      <Section title="Your referrals" about={`Purchases and sales are followed separately. A referral stops earning for good after ${program.referralExpiryDays} days without one.`}>
        <DataTable label="Your referrals" empty="No referrals yet." head={["Member", "Referred", "Bought or sold", "Last purchase", "Last sale", "Status"]} rows={d.referrals.map((r) => [`@${r.name}`, dateOnly(r.attributedAt), r.converted ? "Yes" : "Not yet", dateOnly(r.lastPurchaseAt), dateOnly(r.lastSaleAt), r.status !== "active" ? "Removed" : r.buyingExpiredAt && r.sellingExpiredAt ? "Expired" : r.buyingExpiredAt ? "Purchases expired" : r.sellingExpiredAt && r.lastSaleAt ? "Sales expired" : "Active"])} />
      </Section>

      <Section title="Earnings statement" about="Every line is permanent. Refunds and corrections appear as new lines.">
        <DataTable label="Earnings statement" empty="No earnings yet." head={["Date", "What", "Amount", "Order", "Sale paid", "Available from"]} rows={d.statement.map((l) => [when(l.at), KIND[l.kind] ?? l.kind, `${l.kind === "reversal" || l.kind === "withdrawal_request" ? "-" : ""}${money(l.amountCents)}`, l.orderNumber ?? "—", dateOnly(l.paidAt), l.kind === "accrual" ? dateOnly(l.releaseAt) : "—"])} />
      </Section>

      <Section title="Withdraw" about={`Minimum ${money(program.withdrawalMinCents)}. Identity, tax details and payout setup must be verified first.`}>
        {!program.payoutsEnabled ? <Empty>Founder payouts are not switched on yet. Your available balance is kept for you.</Empty> : (
          <div className="grid max-w-md grid-cols-[minmax(0,1fr)_auto] gap-2"><Input inputMode="decimal" placeholder="Amount in dollars" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount to withdraw" /><Button disabled={withdrawM.isPending || !(cents > 0)} onClick={() => withdrawM.mutate(cents)}>Request</Button></div>
        )}
        <p className="text-xs text-muted-foreground">Identity {f.identityVerified ? "verified" : "not verified"} · Tax details {f.taxStatus.replace("_", " ")} · Payout setup {f.payoutVerified ? "verified" : "not verified"}</p>
        {d.withdrawals.length ? <DataTable label="Withdrawals" empty="" head={["Requested", "Amount", "Status", "Settled"]} rows={d.withdrawals.map((w) => [when(w.requestedAt), money(w.amountCents), w.finalPayout ? `${w.status} (final payout)` : w.status, when(w.settledAt)])} /> : null}
      </Section>

      <Section title="Questions, disputes and reinstatement" about="Tell us if a figure looks wrong or you disagree with a decision. A person reviews every request.">
        <Textarea value={caseText} onChange={(e) => setCaseText(e.target.value)} maxLength={2000} placeholder="Describe the issue (at least 10 characters)" aria-label="Describe the issue" />
        <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={caseM.isPending || caseText.trim().length < 10} onClick={() => caseM.mutate("founder_dispute")}>Send a dispute</Button>{f.status === "terminated" ? <Button variant="outline" disabled={caseM.isPending || caseText.trim().length < 10} onClick={() => caseM.mutate("reinstatement_request")}>Ask to be reinstated</Button> : null}</div>
        {d.cases.length ? <DataTable label="Your requests" empty="" head={["Sent", "Type", "Status", "Answer"]} rows={d.cases.map((c) => [when(c.openedAt), c.kind === "founder_dispute" ? "Dispute" : c.kind === "reinstatement_request" ? "Reinstatement" : "Review", c.status, c.resolution ?? "—"])} /> : null}
      </Section>
    </div>
  );
}
