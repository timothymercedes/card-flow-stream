// Founder Management Center, Owner only. Every figure comes from the server as recorded; lists refresh every 30 seconds.
import { useState } from "react";
import { ScrollStrip } from "@/components/ScrollStrip";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { createFounderReportFn, decideFounderCaseFn, founderOwnerActionFn, getFounderDetailFn, getFounderDirectoryFn, getFounderListsFn, getFounderOverviewFn, getFounderReportFn, publishFounderAgreementFn, setFounderSettingsFn, setFounderVerificationFn, voidFounderReferralFn } from "@/lib/founderProgram.functions";
import { FounderEnrollment, FounderManage } from "./FounderEnrollment";
import { DataTable, dateOnly, Empty, ExportButtons, GateMessage, money, Pager, Section, SIDE_STATE_LABEL, Stat, StatusPill, TierPill, when } from "./founderUi";

const select = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const noFilter = { q: "", reason: "", status: "", tier: "", from: null, to: null, founderId: null, minCents: null, maxCents: null, page: 0 };
const TABS = [["overview", "Overview"], ["enrollment", "Enrollment"], ["directory", "Directory"], ["founder", "Founder"], ["payouts", "Payouts"], ["expiration", "Expiration"], ["investigations", "Investigations"], ["agreements", "Agreements"], ["tax", "Tax"], ["reports", "Reports"], ["settings", "Settings"], ["audit", "Audit"]] as const;
const SWITCHES = [["enrollment_open", "Applications open", "Members can apply; you approve each one."], ["referrals_enabled", "Referrals", "Referral links are recorded."], ["earnings_enabled", "Earnings", "Sales by referred members are recorded and shares calculated."], ["payouts_enabled", "Payouts and transfers", "Founders can withdraw; Owner transfers can be confirmed."], ["spins_enabled", "Complimentary spins", "Needs the wheel repair and prize rules first."], ["seller_bonus_enabled", "Referred seller bonus", "Proposed: 7 extra days at 3%. Not built."], ["buyer_credit_enabled", "Referred buyer credit", "Proposed: $2 spend-only credit. Not built."]] as const;
const NUMBERS = [["monthly_cap_cents", "Monthly limit per founder", "$"], ["withdrawal_min_cents", "Minimum withdrawal", "$"], ["emergency_floor_cents", "Emergency floor (company savings)", "$"], ["qualify_sales_cents", "Qualifying referred sales", "$"], ["qualify_referrals", "Qualifying new referrals", ""], ["qualify_purchasers", "…of which buyers", ""], ["qualify_sellers", "Qualifying sellers with a completed sale", ""], ["conversion_days", "New converting referral every (days)", ""], ["referral_expiry_days", "Referral expiry (days)", ""], ["attribution_window_days", "Referral must be recorded within (days of signup)", ""], ["hold_days", "Hold before release (days, 30 or more)", ""], ["termination_notice_days", "Termination notice (days, 30 or more)", ""], ["agreement_notice_days", "Terms change notice (days, 30 or more)", ""]] as const;

export function FounderCenter() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<string>("overview"), [founderId, setFounderId] = useState<string | null>(null), [draft, setDraft] = useState(""), [dir, setDir] = useState({ q: "", tier: "", status: "", page: 0 });
  const overview = useServerFn(getFounderOverviewFn);
  const o = useQuery({ queryKey: ["founder-overview"], queryFn: () => overview(), refetchInterval: 30_000 });
  const openFounder = (id: string) => { setFounderId(id); setTab("founder"); };
  if (o.isError) return <GateMessage error={o.error} />;
  if (o.isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading the Founder Program…</p>;
  if (!o.data) return <GateMessage error={new Error("Owner access required.")} />;
  if (!o.data.installed) return <Empty>The Founder Program records are not installed here yet.</Empty>;
  const d = o.data, s = d.settings, anyOn = s.enrollment_open || s.referrals_enabled || s.earnings_enabled || s.payouts_enabled;
  return (
    <div className="space-y-4" data-testid="founder-center">
      <div role="status" className={`rounded-xl border p-3 text-sm ${anyOn ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10"}`}>
        <p className="font-bold">{anyOn ? "Parts of the Founder Program are switched on." : "The Founder Program is switched off."}</p>
        <p className="text-muted-foreground">{anyOn ? "See Settings for what is on." : "Applications are closed, no referral is recorded, nothing is earned and nothing is paid."}</p>
      </div>
      <form role="search" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); setDir((x) => ({ ...x, q: draft, page: 0 })); setTab("directory"); }}>
        <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input className="pl-8" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} placeholder="Search founders: name, current or earlier username, founder number, ID or code. Exact email or phone also works." aria-label="Search founders" /></div>
        <Button type="submit">Search</Button>
      </form>
      <Tabs value={tab} onValueChange={setTab}>
        <ScrollStrip label="Founder Management sections" items={TABS.map(([key, label]) => ({ key, label }))} current={tab} onPick={setTab}><TabsList className="w-max">{TABS.map(([k, label]) => <TabsTrigger key={k} value={k}>{label}</TabsTrigger>)}</TabsList></ScrollStrip>
        <TabsContent value="overview" className="space-y-4">
          <Section title="Overview" about={`As of ${when(d.asOf)}. Refreshes every 30 seconds.`} actions={<Button asChild variant="outline" size="sm"><Link to="/admin/owner/founder-account">Open the PullBid Founder Account</Link></Button>}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Founders" value={d.founders.toLocaleString()} note="Limit and applications are under Enrollment" />
              <Stat label="Diamond / Gold / Silver" value={`${d.byTier["diamond"] ?? 0} / ${d.byTier["gold"] ?? 0} / ${d.byTier["silver"] ?? 0}`} />
              <Stat label="Referred members" value={d.referrals.toLocaleString()} />
              <Stat label="Open cases" value={d.openCases} tone={d.openCases ? "warn" : undefined} />
              <Stat label="Pending (owed, on hold)" value={money(d.totals["pending"] ?? 0)} />
              <Stat label="Available to founders" value={money(d.totals["available"] ?? 0)} />
              <Stat label="Being paid" value={money(d.totals["processing"] ?? 0)} note={`${d.withdrawalsInProgress} withdrawal${d.withdrawalsInProgress === 1 ? "" : "s"} in progress`} />
              <Stat label="Paid to founders" value={money(d.totals["paid"] ?? 0)} />
              <Stat label="Company savings held" value={money(Number(d.position["reconciled_cents"] ?? 0))} note={`${money(Number(d.position["provisional_cents"] ?? 0))} provisional`} />
              <Stat label="Founders owing back" value={d.integrity["founders_owing"] ?? 0} tone={d.integrity["founders_owing"] ? "warn" : undefined} />
              <Stat label="Books agree" value={d.integrity["balanced"] ? "Yes" : "No"} tone={d.integrity["balanced"] ? "good" : "bad"} note={`${d.integrity["chain"]?.lines ?? 0} ledger lines, chain ${d.integrity["chain"]?.ok ? "intact" : "broken"}`} />
              <Stat label="Sales over 10% / months over limit" value={`${d.integrity["sales_over_ten_percent"] ?? 0} / ${d.integrity["months_over_cap"] ?? 0}`} tone={(d.integrity["sales_over_ten_percent"] || d.integrity["months_over_cap"]) ? "bad" : "good"} />
            </div>
            <DataTable label="Founders by status" empty="No founders yet." head={["Status", "Founders"]} rows={Object.entries(d.byStatus).map(([k, v]) => [<StatusPill key={k} status={k} />, v])} />
          </Section>
        </TabsContent>
        <TabsContent value="enrollment"><FounderEnrollment /></TabsContent>
        <TabsContent value="directory"><Directory filter={dir} setFilter={setDir} onOpen={openFounder} /></TabsContent>
        <TabsContent value="founder">{founderId ? <FounderDetail id={founderId} onChanged={() => void qc.invalidateQueries({ queryKey: ["founder-overview"] })} /> : <Empty>Choose a founder from the Directory, or search above.</Empty>}</TabsContent>
        <TabsContent value="payouts"><Lists part="payouts" onOpen={openFounder} /></TabsContent>
        <TabsContent value="expiration"><Lists part="expiration" onOpen={openFounder} /></TabsContent>
        <TabsContent value="investigations"><Lists part="investigations" onOpen={openFounder} /></TabsContent>
        <TabsContent value="agreements"><Lists part="agreements" onOpen={openFounder} noticeDays={s.agreement_notice_days} /></TabsContent>
        <TabsContent value="tax"><Lists part="tax" onOpen={openFounder} /></TabsContent>
        <TabsContent value="reports"><Lists part="reports" onOpen={openFounder} /></TabsContent>
        <TabsContent value="settings"><Settings settings={s} released={d.released} /></TabsContent>
        <TabsContent value="audit">
          <Section title="Audit trail" about="Who did what, including searches, sensitive lookups and exports. Entries cannot be edited or removed.">
            <DataTable label="Audit trail" empty="Nothing recorded yet." head={["When", "Action", "About", "Details"]} rows={d.audit.map((a) => [when(a.at), a.action.replace(/_/g, " "), a.target ? a.target.slice(0, 18) : "—", <span key={a.id} className="font-mono text-xs">{JSON.stringify(a.details).slice(0, 90)}</span>])} />
          </Section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Directory({ filter, setFilter, onOpen }: { filter: { q: string; tier: string; status: string; page: number }; setFilter: (f: { q: string; tier: string; status: string; page: number }) => void; onOpen: (id: string) => void }) {
  const load = useServerFn(getFounderDirectoryFn);
  const q = useQuery({ queryKey: ["founder-directory", filter], queryFn: () => load({ data: filter }), placeholderData: keepPreviousData, refetchInterval: 30_000 });
  if (q.isError) return <GateMessage error={q.error} />;
  const d = q.data;
  return (
    <Section title="Founder directory" about={d ? `${d.count.toLocaleString()} of ${d.total.toLocaleString()} founders${filter.q ? ` match “${filter.q}”` : ""}` : "Loading…"}>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">Tier</span><select className={select} value={filter.tier} onChange={(e) => setFilter({ ...filter, tier: e.target.value, page: 0 })}><option value="">Any tier</option><option value="diamond">Diamond</option><option value="gold">Gold</option><option value="silver">Silver</option></select></label>
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">Status</span><select className={select} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 0 })}><option value="">Any status</option>{["active", "grace", "suspended", "final_warning", "terminated", "fraud_hold"].map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}</select></label>
        {filter.q || filter.tier || filter.status ? <Button variant="outline" size="sm" onClick={() => setFilter({ q: "", tier: "", status: "", page: 0 })}>Clear</Button> : null}
      </div>
      <DataTable label="Founder directory" empty={d ? "No founder matches." : "Loading…"} head={["Founder", "Name", "Username", "Joined", "Status", "Since", "Missed months", "Identity", "Tax", "Payout", ""]}
        rows={(d?.rows ?? []).map((r) => [<span key="t" className="flex items-center gap-1"><TierPill tier={r.tier} number={r.number} />{r.legendary ? <span className="rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-xs font-bold text-fuchsia-700 ring-1 ring-fuchsia-500/40 dark:text-fuchsia-200">Legendary</span> : null}{r.removed ? <span className="text-xs text-muted-foreground">removed</span> : r.ownerSuspended ? <span className="text-xs text-orange-600 dark:text-orange-300">suspended</span> : null}</span>, r.name ?? "—", r.username ? `@${r.username}` : r.usernameAtJoin ? `@${r.usernameAtJoin} (when joined)` : "—", dateOnly(r.joinedAt), <StatusPill key="s" status={r.status} />, dateOnly(r.statusSince), r.missedMonths, r.identityVerified ? "Verified" : "No", r.taxStatus.replace("_", " "), r.payoutVerified ? "Verified" : "No", <Button key="o" size="sm" variant="outline" onClick={() => onOpen(r.id)}>Open</Button>])} />
      {d ? <Pager page={d.page} pages={d.pages} onPage={(page) => setFilter({ ...filter, page })} /> : null}
    </Section>
  );
}

function FounderDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(getFounderDetailFn), act = useServerFn(founderOwnerActionFn), verify = useServerFn(setFounderVerificationFn), voidRef = useServerFn(voidFounderReferralFn), report = useServerFn(createFounderReportFn);
  const [why, setWhy] = useState(""), [person, setPerson] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["founder-detail", id], queryFn: () => load({ data: { founderId: id } }), refetchInterval: 30_000 });
  const done = () => { setWhy(""); void qc.invalidateQueries({ queryKey: ["founder-detail", id] }); onChanged(); };
  const actM = useMutation({ mutationFn: (action: "fraud_hold" | "clear_hold" | "terminate_fraud" | "reinstate" | "revoke_recognition" | "restore_recognition") => act({ data: { founderId: id, action, reason: why } }), onSuccess: (r) => { if (r.ok) { toast.success("Recorded"); done(); } else toast.error(r.message); }, onError: (e) => toast.error(e.message) });
  const verM = useMutation({ mutationFn: (patch: { identityVerified?: boolean; taxStatus?: "not_collected" | "collected" | "verified"; payoutVerified?: boolean }) => verify({ data: { founderId: id, reason: why, ...patch } }), onSuccess: () => { toast.success("Verification record updated"); done(); }, onError: (e) => toast.error(e.message) });
  const voidM = useMutation({ mutationFn: (referredId: string) => voidRef({ data: { referredId, status: "void_fraud", reason: why } }), onSuccess: (r) => { toast.success(`Referral voided; ${r.sales} sale${r.sales === 1 ? "" : "s"} reversed`); done(); }, onError: (e) => toast.error(e.message) });
  if (q.isError) return <GateMessage error={q.error} />;
  if (q.isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading founder…</p>;
  const d = q.data;
  if (!d) return <Empty>Founder not found.</Empty>;
  const f = d.founder, b = d.balances, ok = why.trim().length >= 5;
  const side = (kind: "selling" | "buying") => {
    const list = d.referrals.filter((r) => (kind === "selling" ? r.isSeller || r.selling.orders > 0 : r.buying.orders > 0 || !r.isSeller));
    return (
      <div className="space-y-3">
        <DataTable label={kind === "selling" ? "Referred sellers" : "Referred buyers"} empty={kind === "selling" ? "No referred sellers." : "No referred buyers."} head={["Member", "Referred", "Status", kind === "selling" ? "Last sale" : "Last purchase", "Expired", "Orders", "Eligible", "Sale value", "Commission", "Founder earned", "To company", "To company after cutoff", ""]}
          rows={list.map((r) => { const x = r[kind]; return [r.username ? `@${r.username}` : r.id.slice(0, 8), dateOnly(r.attributedAt), r.status === "active" ? "Active" : `Voided: ${r.voidReason ?? ""}`, dateOnly(kind === "selling" ? r.lastSaleAt : r.lastPurchaseAt), when(kind === "selling" ? r.sellingExpiredAt : r.buyingExpiredAt), x.orders, x.eligibleOrders, money(x.saleCents), money(x.commissionCents), money(x.founderCents), money(x.companyCents), money(x.afterCutoffCompanyCents),
            <span key="a" className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setPerson(person === r.id ? null : r.id)}>{person === r.id ? "Hide sales" : "Sales"}</Button>{r.status === "active" ? <Button size="sm" variant="outline" disabled={!ok || voidM.isPending} title={ok ? "Void as fraudulent" : "Write a reason above first"} onClick={() => voidM.mutate(r.id)}>Void</Button> : null}</span>]; })} />
        {person && list.some((r) => r.id === person) ? <SalesTable founderId={id} sales={d.sales.filter((s) => (kind === "selling" ? s.sellerId === person : s.buyerId === person))} label="Every eligible and ineligible sale for this member" /> : null}
      </div>
    );
  };
  return (
    <div className="space-y-4" data-testid="founder-detail">
      <Section title={`${f.name ?? (f.username ? `@${f.username}` : "Founder")}`} about={`${f.username ? `@${f.username}` : ""}${f.usernameAtJoin && f.usernameAtJoin !== f.username ? ` · joined as @${f.usernameAtJoin}` : ""} · ID ${f.id} · code ${f.code}`}
        actions={<div className="flex flex-wrap items-center gap-2"><TierPill tier={f.tier} number={f.number} /><StatusPill status={f.status} /></div>}>
        <div className="flex flex-wrap gap-4">
          <div><p className="mb-1 text-xs font-semibold text-muted-foreground">Founder report</p><ExportButtons label="Download this founder's report" make={(format) => report({ data: { kind: "founder", format, founderId: id, filter: noFilter } })} /></div>
          <div><p className="mb-1 text-xs font-semibold text-muted-foreground">Evidence package</p><ExportButtons label="Download the evidence package" make={(format) => report({ data: { kind: "evidence_package", format, founderId: id, filter: noFilter } })} /></div>
        </div>
      </Section>
      <Tabs defaultValue="overview">
        <ScrollStrip label="Founder record sections"><TabsList className="w-max">{["Overview", "Sellers", "Buyers", "Earnings", "Withdrawals", "Inactivity", "Agreements", "Evidence"].map((t) => <TabsTrigger key={t} value={t.toLowerCase()}>{t}</TabsTrigger>)}</TabsList></ScrollStrip>
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Lifetime earned" value={money(b.lifetimeCents)} /><Stat label="Pending" value={money(b.pendingCents)} /><Stat label="Available" value={money(b.availableCents)} /><Stat label="Being paid" value={money(b.processingCents)} />
            <Stat label="Paid" value={money(b.paidCents)} /><Stat label="Reversed" value={money(b.reversedCents)} /><Stat label="Owes back" value={money(b.owedCents)} tone={b.owedCents ? "bad" : undefined} /><Stat label="To company savings" value={money(d.companyContributedCents)} note={`${money(d.companyTransferredCents)} already transferred`} />
          </div>
          <DataTable label="Founder facts" empty="" head={["Joined", "Status since", "Not eligible since", "Reason", "Missed months", "Termination notice", "Termination effective", "Last converting referral", "Spins recorded"]} rows={[[when(f.joinedAt), when(f.statusSince), when(f.ineligibleSince), f.ineligibleReason ?? "—", f.missedMonths, when(f.terminationNoticeAt), when(f.terminationEffectiveAt), when(f.lastConversionAt), f.spinsGranted]]} />
          <FounderManage founder={f} programCapCents={null} onChanged={done} />
          <Section title="Owner actions" about="Each one needs a reason and is recorded with your name and the time. Nothing here changes what was already earned, except a confirmed fraud reversal.">
            <Textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} placeholder="Reason (at least 5 characters)" aria-label="Reason for the action" />
            <div className="flex flex-wrap gap-2">
              {f.status !== "fraud_hold" && f.status !== "terminated" ? <Button variant="outline" size="sm" disabled={!ok || actM.isPending} onClick={() => actM.mutate("fraud_hold")}>Place under review</Button> : null}
              {f.status === "fraud_hold" ? <><Button variant="outline" size="sm" disabled={!ok || actM.isPending} onClick={() => actM.mutate("clear_hold")}>Clear the review</Button><Button variant="destructive" size="sm" disabled={!ok || actM.isPending} onClick={() => actM.mutate("terminate_fraud")}>End for confirmed fraud</Button></> : null}
              {f.status === "terminated" ? <Button variant="outline" size="sm" disabled={!ok || actM.isPending} onClick={() => actM.mutate("reinstate")}>Reinstate from now</Button> : null}
              <Button variant="outline" size="sm" disabled={!ok || actM.isPending} onClick={() => actM.mutate(f.recognition ? "revoke_recognition" : "restore_recognition")}>{f.recognition ? "Withdraw recognition" : "Restore recognition"}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground">Before any cash payment:</span>
              <Button variant="outline" size="sm" disabled={!ok || verM.isPending} onClick={() => verM.mutate({ identityVerified: !f.identityVerified })}>Identity: {f.identityVerified ? "verified" : "not verified"}</Button>
              <Button variant="outline" size="sm" disabled={!ok || verM.isPending} onClick={() => verM.mutate({ taxStatus: f.taxStatus === "verified" ? "not_collected" : f.taxStatus === "collected" ? "verified" : "collected" })}>Tax details: {f.taxStatus.replace("_", " ")}</Button>
              <Button variant="outline" size="sm" disabled={!ok || verM.isPending} onClick={() => verM.mutate({ payoutVerified: !f.payoutVerified })}>Payout setup: {f.payoutVerified ? "verified" : "not verified"}</Button>
            </div>
          </Section>
          <DataTable label="Status history" empty="No status changes." head={["Effective", "From", "To", "Reason", "Recorded"]} rows={d.statusHistory.map((e) => [when(e.effectiveAt), e.from ? <StatusPill key="f" status={e.from} /> : "—", <StatusPill key="t" status={e.to} />, e.reason, when(e.recordedAt)])} />
        </TabsContent>
        <TabsContent value="sellers">{side("selling")}</TabsContent>
        <TabsContent value="buyers">{side("buying")}</TabsContent>
        <TabsContent value="earnings" className="space-y-4">
          <SalesTable founderId={id} sales={d.sales} label="Every sale involving this founder's referrals, eligible or not" />
          {!d.salesComplete ? <p className="text-xs text-amber-600 dark:text-amber-300">Showing the most recent 5,000 sales. Reports include the same range.</p> : null}
          <DataTable label="Ledger" empty="No ledger lines." head={["Line", "Date", "Account", "What", "From", "To", "Amount", "Reason", "Order", "Provider reference", "Fingerprint"]} rows={d.ledger.map((l) => [l.seq, when(l.at), l.account === "company" ? "Company savings" : "Founder", l.kind.replace(/_/g, " "), l.from ?? "—", l.to ?? "—", money(l.amountCents), l.reason.replace(/_/g, " "), l.orderId ? l.orderId.slice(0, 8) : "—", l.providerRef ?? "—", <span key="h" className="font-mono text-xs">{l.hash}</span>])} />
        </TabsContent>
        <TabsContent value="withdrawals"><DataTable label="Withdrawals" empty="No withdrawals." head={["Requested", "Amount", "Status", "Final payout", "Simulated", "Provider reference", "Settled"]} rows={d.withdrawals.map((w) => [when(w.requestedAt), money(w.amountCents), w.status, w.finalPayout ? "Yes" : "No", w.simulated ? "Yes" : "No", w.providerRef ?? "—", when(w.settledAt)])} /></TabsContent>
        <TabsContent value="inactivity" className="space-y-4">
          <DataTable label="Monthly results" empty="No month has been closed for this founder yet." head={["Month", "New referrals", "Buyers", "Sellers", "Referred sales", "Recent conversion", "Qualified", "Before", "After", "Effective"]} rows={d.months.map((m) => [m.month.slice(0, 7), m.newReferrals, m.purchasers, m.sellers, money(m.salesCents), m.convertedRecently ? "Yes" : "No", m.qualified ? "Yes" : "No", <StatusPill key="b" status={m.statusBefore} />, <StatusPill key="a" status={m.statusAfter} />, when(m.effectiveAt)])} />
          <DataTable label="Referral inactivity" empty="No referrals." head={["Member", "Last purchase", "Purchase warning", "Purchases expired", "Last sale", "Sale warning", "Sales expired"]} rows={d.referrals.map((r) => [r.username ? `@${r.username}` : r.id.slice(0, 8), when(r.lastPurchaseAt), r.buyingWarnStage ? `${r.buyingWarnStage * 30} days` : "—", when(r.buyingExpiredAt), when(r.lastSaleAt), r.sellingWarnStage ? `${r.sellingWarnStage * 30} days` : "—", when(r.sellingExpiredAt)])} />
        </TabsContent>
        <TabsContent value="agreements"><DataTable label="Agreement answers" empty="No answers recorded." head={["Version", "Answer", "When", "Text fingerprint"]} rows={d.agreements.history.map((h: { version: number; decision: string; decided_at: string; body_sha256: string }) => [h.version, h.decision, when(h.decided_at), <span key="h" className="font-mono text-xs">{String(h.body_sha256).slice(0, 24)}</span>])} /></TabsContent>
        <TabsContent value="evidence" className="space-y-4">
          <DataTable label="Notices sent" empty="No notices." head={["Sent", "Kind", "Effective", "In-app", "Text"]} rows={d.notices.map((x) => [when(x.at), x.kind.replace(/_/g, " "), when(x.effectiveAt), x.inApp ? "Delivered" : "Not delivered", <span key="b" className="whitespace-normal">{x.body}</span>])} />
          <DataTable label="Cases" empty="No cases." head={["Opened", "Type", "Status", "Summary", "Outcome"]} rows={d.cases.map((c) => [when(c.openedAt), c.kind.replace(/_/g, " "), c.status, <span key="s" className="whitespace-normal">{c.summary}</span>, c.resolution ?? "—"])} />
          <DataTable label="Audit" empty="No audit entries." head={["When", "Action", "Details"]} rows={d.audit.map((a) => [when(a.at), a.action.replace(/_/g, " "), <span key="d" className="font-mono text-xs">{JSON.stringify(a.details).slice(0, 90)}</span>])} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

type Sale = { orderId: string; orderNumber: string | null; streamId: string | null; paidAt: string; buyer: string | null; seller: string | null; eligible: boolean; ineligibleReason: string | null; saleCents: number; commissionCents: number; buyerFounderId: string | null; buyerState: string; buyerFounderCents: number; buyerCompanyCents: number; sellerFounderId: string | null; sellerState: string; sellerFounderCents: number; sellerCompanyCents: number; state: string; releaseAt: string | null; releasedAt: string | null };
function SalesTable({ founderId, sales, label }: { founderId: string; sales: Sale[]; label: string }) {
  return <DataTable label={label} empty="No sales." head={["Paid", "Order", "Where", "Seller", "Buyer", "Eligible", "Sale", "Final commission", "Seller side", "Buyer side", "Founder earned", "To company", "State", "Available from"]}
    rows={sales.map((s) => { const sm = s.sellerFounderId === founderId, bm = s.buyerFounderId === founderId; return [when(s.paidAt), s.orderNumber ?? s.orderId.slice(0, 8), s.streamId ? `Live show ${s.streamId.slice(0, 8)}` : "Marketplace", s.seller ? `@${s.seller}` : "—", s.buyer ? `@${s.buyer}` : "—", s.eligible ? "Yes" : `No (${(s.ineligibleReason ?? "").replace(/_/g, " ")})`, money(s.saleCents), money(s.commissionCents),
      SIDE_STATE_LABEL[sm ? s.sellerState : s.sellerFounderId ? "other" : "none"], SIDE_STATE_LABEL[bm ? s.buyerState : s.buyerFounderId ? "other" : "none"], money((sm ? s.sellerFounderCents : 0) + (bm ? s.buyerFounderCents : 0)), money((sm ? s.sellerCompanyCents : 0) + (bm ? s.buyerCompanyCents : 0)), s.state, s.releasedAt ? `Released ${dateOnly(s.releasedAt)}` : dateOnly(s.releaseAt)]; })} />;
}

function Lists({ part, onOpen, noticeDays }: { part: "payouts" | "expiration" | "investigations" | "agreements" | "tax" | "reports"; onOpen: (id: string) => void; noticeDays?: number }) {
  const qc = useQueryClient();
  const load = useServerFn(getFounderListsFn), decide = useServerFn(decideFounderCaseFn), publish = useServerFn(publishFounderAgreementFn), fetchReport = useServerFn(getFounderReportFn);
  const q = useQuery({ queryKey: ["founder-lists"], queryFn: () => load(), refetchInterval: 30_000 });
  const [why, setWhy] = useState(""), [title, setTitle] = useState(""), [body, setBody] = useState(""), [date, setDate] = useState("");
  const decideM = useMutation({ mutationFn: (v: { caseId: string; status: "cleared" | "confirmed" | "granted" | "denied" }) => decide({ data: { ...v, resolution: why } }), onSuccess: () => { toast.success("Case updated"); setWhy(""); void qc.invalidateQueries({ queryKey: ["founder-lists"] }); }, onError: (e) => toast.error(e.message) });
  const publishM = useMutation({ mutationFn: () => publish({ data: { title, body, effectiveAt: new Date(`${date}T05:00:00Z`).toISOString() } }), onSuccess: (r) => { if (r.ok) { toast.success(`Version ${r.version} published`); setTitle(""); setBody(""); setDate(""); void qc.invalidateQueries({ queryKey: ["founder-lists"] }); } else toast.error(r.message); }, onError: (e) => toast.error(e.message) });
  const again = async (id: string, format: "pdf" | "xlsx" | "csv") => { try { const r = await fetchReport({ data: { id, format } }); if (!r.verified) { toast.error("The stored report no longer matches its fingerprint. It was not downloaded."); return; } const { downloadFounderReport } = await import("@/lib/founderReports"); await downloadFounderReport(r); } catch (e) { toast.error(e instanceof Error ? e.message : "The report could not be opened."); } };
  if (q.isError) return <GateMessage error={q.error} />;
  if (!q.data) return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>;
  const d = q.data, open = (id: string, no: number) => <Button size="sm" variant="outline" onClick={() => onOpen(id)}>#{no}</Button>;
  if (part === "payouts") return <Section title="Payouts" about="Founder withdrawals. Real payouts are switched off; nothing here has left PullBid Live."><DataTable label="Withdrawals" empty="No withdrawals have been requested." head={["Founder", "Requested", "Amount", "Status", "Final payout", "Simulated", "Provider reference", "Settled"]} rows={d.withdrawals.map((w) => [open(w.founderId, w.founderNumber), when(w.requestedAt), money(w.amountCents), w.status, w.finalPayout ? "Yes" : "No", w.simulated ? "Yes" : "No", w.providerRef ?? "—", when(w.settledAt)])} /></Section>;
  if (part === "expiration") return <div className="space-y-4">
    <Section title="Financial participation ending soon" about="Founders on a final warning whose end date is within 30 days."><DataTable label="Ending soon" empty="No founder is within 30 days of an end date." head={["Founder", "Ends"]} rows={d.ending.map((e) => [open(e.founderId, e.founderNumber), when(e.effectiveAt)])} /></Section>
    <Section title="Referral inactivity" about="Referrals with a warning or an expiry. Purchases and sales are followed separately; an expiry is permanent."><DataTable label="Referral inactivity" empty="No referral has a warning or an expiry." head={["Founder", "Member", "Referred", "Last purchase", "Purchase warning", "Purchases expired", "Last sale", "Sale warning", "Sales expired"]} rows={d.expiration.map((r) => [open(r.founderId, r.founderNumber), r.username ? `@${r.username}` : r.referredId.slice(0, 8), dateOnly(r.attributedAt), dateOnly(r.lastPurchaseAt), r.buyingStage ? `${r.buyingStage * 30} days` : "—", when(r.buyingExpiredAt), dateOnly(r.lastSaleAt), r.sellingStage ? `${r.sellingStage * 30} days` : "—", when(r.sellingExpiredAt)])} /></Section>
  </div>;
  if (part === "investigations") return <Section title="Fraud reviews, disputes and reinstatement requests" about="Write the outcome, then choose it. The founder is told when a review is opened or closed.">
    <Textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} placeholder="Outcome (at least 5 characters)" aria-label="Outcome" />
    <DataTable label="Cases" empty="No cases." head={["Founder", "Opened", "Type", "Status", "Summary", "Outcome", ""]} rows={d.cases.map((c) => [open(c.founderId, c.founderNumber), when(c.openedAt), c.kind.replace(/_/g, " "), c.status, <span key="s" className="whitespace-normal">{c.summary}</span>, c.resolution ?? "—",
      c.status === "open" && c.kind !== "fraud_investigation" ? <span key="a" className="flex gap-1"><Button size="sm" variant="outline" disabled={why.trim().length < 5 || decideM.isPending} onClick={() => decideM.mutate({ caseId: c.id, status: "granted" })}>Grant</Button><Button size="sm" variant="outline" disabled={why.trim().length < 5 || decideM.isPending} onClick={() => decideM.mutate({ caseId: c.id, status: "denied" })}>Deny</Button></span> : c.status === "open" ? "Decide on the founder's page" : ""])} />
    <p className="text-xs text-muted-foreground">Granting a reinstatement request records the decision; use “Reinstate from now” on the founder's page to restart earnings.</p>
  </Section>;
  if (part === "agreements") return <div className="space-y-4">
    <Section title="Founder terms" about={`Each version is permanent. After the first, a new version must be published at least ${noticeDays ?? 30} days before it takes effect, and every founder is notified. It applies only to sales after its effective date.`}>
      <DataTable label="Versions" empty="No terms have been published. Founders cannot earn until version 1 exists and is accepted." head={["Version", "Title", "Published", "Effective", "Accepted", "Declined", "No answer", "Text fingerprint"]} rows={d.agreements.map((v) => [v.version, v.title, when(v.publishedAt), when(v.effectiveAt), v.accepted, v.declined, Math.max(0, v.founders - v.accepted - v.declined), <span key="h" className="font-mono text-xs">{v.sha256.slice(0, 24)}</span>])} />
    </Section>
    <Section title="Publish a new version" about="Draft text must be reviewed by legal counsel before it is published. Publishing cannot be undone.">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Title" aria-label="Title" />
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} placeholder="Full text of the terms" aria-label="Full text of the terms" />
      <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Effective date (midnight Eastern)</span><Input type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} /></label><Button disabled={publishM.isPending || title.trim().length < 3 || body.trim().length < 50 || !date} onClick={() => publishM.mutate()}>Publish and notify founders</Button></div>
    </Section>
  </div>;
  if (part === "tax") return <Section title="Verification before payment" about="No cash is paid to a founder until identity, tax details and payout setup are all verified. Tax documents themselves are not stored here; this is the status only.">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Founders" value={d.tax.total} /><Stat label="Identity verified" value={d.tax.identityVerified} /><Stat label="Tax details verified" value={d.tax.taxVerified} note={`${d.tax.taxCollected} collected, not yet verified`} /><Stat label="Payout setup verified" value={d.tax.payoutVerified} /></div>
    <p className="text-sm text-muted-foreground">Collecting tax details, year-end reporting and paying members who are not sellers all need your advisers' and the payment provider's confirmation before payouts are switched on. Change a founder's verification on their page.</p>
  </Section>;
  if (part === "reports") return <Section title="Report history" about="Every export is stored with the exact data, its fingerprint, who made it and when. Download it again in any format; it is checked against its fingerprint first.">
    <DataTable label="Report history" empty="No reports have been exported yet." head={["Report", "Created", "Type", "Founder", "Rows", "As of", "Fingerprint", "Download again"]} rows={d.reports.map((r) => [`FR-${String(r.number).padStart(6, "0")}`, when(r.at), r.kind.replace(/_/g, " "), r.founderNumber ? `#${r.founderNumber}` : "—", r.rows, when(r.asOf), <span key="h" className="font-mono text-xs">{r.sha256.slice(0, 16)}</span>,
      <span key="d" className="flex gap-1">{(["pdf", "xlsx", "csv"] as const).map((f) => <Button key={f} size="sm" variant="outline" onClick={() => void again(r.id, f)}>{f === "xlsx" ? "Excel" : f.toUpperCase()}</Button>)}</span>])} />
    <p className="text-xs text-muted-foreground">How long reports and personal details are kept, legal holds and deletion requests are subject to legal review; nothing here promises to keep personal information forever.</p>
  </Section>;
  return null;
}

function Settings({ settings, released }: { settings: Record<string, unknown>; released: boolean }) {
  const qc = useQueryClient();
  const save = useServerFn(setFounderSettingsFn), load = useServerFn(getFounderListsFn);
  const hist = useQuery({ queryKey: ["founder-lists"], queryFn: () => load() });
  const [patch, setPatch] = useState<Record<string, boolean | number>>({}), [why, setWhy] = useState("");
  const m = useMutation({ mutationFn: () => save({ data: { patch, reason: why } }), onSuccess: (r) => { if (r.ok) { toast.success("Saved. Applies to the future only."); setPatch({}); setWhy(""); void qc.invalidateQueries({ queryKey: ["founder-overview"] }); void qc.invalidateQueries({ queryKey: ["founder-lists"] }); } else toast.error(r.message); }, onError: (e) => toast.error(e.message) });
  const val = (k: string) => (k in patch ? patch[k] : settings[k]);
  return (
    <div className="space-y-4">
      <Section title="Switches" about={released ? "Each part can be switched on separately." : "Applications and referral links can be switched on now. Earnings, payouts, spins and bonuses stay locked until the launch approvals (legal, tax, payment provider, funding and profitability) are recorded. Switching off is always possible."}>
        <ul className="grid gap-2 sm:grid-cols-2">{SWITCHES.map(([k, label, about]) => <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border p-3"><div className="min-w-0"><p className="text-sm font-bold">{label}</p><p className="text-xs text-muted-foreground">{about}</p></div><Switch checked={val(k) === true} disabled={!released && val(k) !== true && k !== "enrollment_open" && k !== "referrals_enabled"} onCheckedChange={(v) => setPatch((p) => ({ ...p, [k]: v }))} aria-label={label} /></li>)}</ul>
      </Section>
      <Section title="Limits and thresholds" about="Draft defaults pending your final review. A change applies only to future sales and months. The tier ranges, the 10% / 7.5% / 5% shares and the 10% ceiling per sale are fixed and cannot be changed here.">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{NUMBERS.map(([k, label, unit]) => { const raw = Number(val(k) ?? 0); return <li key={k} className="grid gap-1"><label className="text-xs font-semibold text-muted-foreground" htmlFor={`fs-${k}`}>{label}</label><Input id={`fs-${k}`} inputMode="decimal" value={unit === "$" ? (raw / 100).toString() : raw.toString()} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) setPatch((p) => ({ ...p, [k]: unit === "$" ? Math.round(v * 100) : Math.round(v) })); }} /></li>; })}</ul>
        <Textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} placeholder="Reason for this change (at least 5 characters)" aria-label="Reason for this change" />
        <div className="flex flex-wrap gap-2"><Button disabled={m.isPending || !Object.keys(patch).length || why.trim().length < 5} onClick={() => m.mutate()}>Save changes</Button>{Object.keys(patch).length ? <Button variant="outline" onClick={() => setPatch({})}>Discard</Button> : null}</div>
      </Section>
      <Section title="Change history"><DataTable label="Settings history" empty="No setting has been changed." head={["When", "Reason", "Changes"]} rows={(hist.data?.settingsHistory ?? []).map((h) => [when(h.at), h.reason ?? "—", <span key="c" className="whitespace-normal">{h.changes.map((c) => `${c.key.replace(/_/g, " ")}: ${String(c.from)} → ${String(c.to)}`).join("; ") || "no value changed"}</span>])} /></Section>
    </div>
  );
}
