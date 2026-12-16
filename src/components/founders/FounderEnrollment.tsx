// Owner only: Founder applications, invitations, the enrollment limit and the monthly planning budget, plus the management
// controls on one founder's page. Every step goes through the Owner-checked server functions; nothing here moves money.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { decideFounderApplicationFn, getFounderEnrollmentFn, inviteFounderFn, manageFounderFn, setFounderEnrollmentFn, setFounderSettingsFn } from "@/lib/founderProgram.functions";
import { APPLICATION_STATUS_LABEL, PUBLIC_ORIGIN } from "@/lib/founderEnrollment";
import { DataTable, dateOnly, Empty, GateMessage, money, Pager, Section, Stat, when } from "./founderUi";

const select = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const dollars = (v: string): number | null => { const x = Number(v); return v.trim() === "" || !Number.isFinite(x) || x < 0 ? null : Math.round(x * 100); };
const JOIN_LINK = `${PUBLIC_ORIGIN}/founders/join`;

export function FounderEnrollment() {
  const qc = useQueryClient();
  const load = useServerFn(getFounderEnrollmentFn), decide = useServerFn(decideFounderApplicationFn), invite = useServerFn(inviteFounderFn), setEnroll = useServerFn(setFounderEnrollmentFn), setSettings = useServerFn(setFounderSettingsFn);
  const [filter, setFilter] = useState({ status: "pending", q: "", page: 0 }), [draft, setDraft] = useState("");
  const [why, setWhy] = useState(""), [legendary, setLegendary] = useState(false), [capText, setCapText] = useState("");
  const [name, setName] = useState(""), [inviteLegendary, setInviteLegendary] = useState(false), [inviteCap, setInviteCap] = useState(""), [inviteWhy, setInviteWhy] = useState("");
  const [limitText, setLimitText] = useState(""), [budgetText, setBudgetText] = useState(""), [setWhyText, setSetWhyText] = useState("");
  const q = useQuery({ queryKey: ["founder-enrollment", filter], queryFn: () => load({ data: filter }), placeholderData: keepPreviousData, refetchInterval: 30_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["founder-enrollment"] }); void qc.invalidateQueries({ queryKey: ["founder-overview"] }); void qc.invalidateQueries({ queryKey: ["founder-directory"] }); };
  const fail = (e: Error) => toast.error(e.message);
  const decideM = useMutation({ mutationFn: (v: { applicationId: string; decision: "approve" | "reject" | "waitlist" }) => decide({ data: { ...v, reason: why, legendary: v.decision === "approve" && legendary, capCents: v.decision === "approve" ? dollars(capText) : null } }),
    onSuccess: (r, v) => { if (r.ok) { toast.success(v.decision === "approve" ? `Approved${r.number ? `: Founder #${r.number}` : ""}` : v.decision === "reject" ? "Application rejected" : "Moved to the waitlist"); setWhy(""); setLegendary(false); setCapText(""); } else toast.error(r.message); refresh(); }, onError: fail });
  const inviteM = useMutation({ mutationFn: () => invite({ data: { username: name, legendary: inviteLegendary, capCents: dollars(inviteCap), reason: inviteWhy } }), onSuccess: (r) => { if (r.ok) { toast.success("Invitation sent"); setName(""); setInviteWhy(""); setInviteCap(""); setInviteLegendary(false); } else toast.error(r.message); refresh(); }, onError: fail });
  const openM = useMutation({ mutationFn: (open: boolean) => setSettings({ data: { patch: { enrollment_open: open }, reason: setWhyText } }), onSuccess: (r) => { if (r.ok) { toast.success("Saved"); setSetWhyText(""); } else toast.error(r.message); refresh(); }, onError: fail });
  const enrollM = useMutation({ mutationFn: (v: { limit?: number | null; budgetCents?: number | null }) => setEnroll({ data: { ...v, reason: setWhyText } }), onSuccess: (r) => { if (r.ok) { toast.success("Saved"); setSetWhyText(""); setLimitText(""); setBudgetText(""); } else toast.error(r.message); refresh(); }, onError: fail });
  if (q.isError) return <GateMessage error={q.error} />;
  if (!q.data) return <p className="py-10 text-center text-sm text-muted-foreground">Loading enrollment…</p>;
  if (!q.data.installed) return <Empty>Founder enrollment is not installed here yet.</Empty>;
  const d = q.data, ok = why.trim().length >= 5, setOk = setWhyText.trim().length >= 5, b = d.budget;
  return (
    <div className="space-y-4" data-testid="founder-enrollment">
      <Section title="Founders" about="Each Founder is counted once.">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total" value={d.totals.total} note={`${d.legendary} Legendary`} /><Stat label="Active" value={d.totals.active} tone="good" /><Stat label="Inactive" value={d.totals.inactive} note="Paused by the monthly rules or ended" />
          <Stat label="Suspended" value={d.totals.suspended} tone={d.totals.suspended ? "warn" : undefined} note="By you, or under review" /><Stat label="Removed" value={d.totals.removed} />
        </div>
      </Section>
      <Section title="Applications" about="Applying grants nothing. A member becomes a Founder only when you approve.">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {(["pending", "waitlisted", "invited", "approved", "rejected"] as const).map((k) => <Stat key={k} label={k === "pending" ? "Pending" : k === "waitlisted" ? "Waitlisted" : k === "invited" ? "Invited" : k === "approved" ? "Approved" : "Rejected"} value={d.byStatus[k] ?? 0} tone={k === "pending" && d.byStatus[k] ? "warn" : undefined} />)}
        </div>
        <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setFilter((x) => ({ ...x, q: draft, page: 0 })); }}>
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Status</span><select className={select} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 0 })} aria-label="Application status"><option value="">All</option>{(["pending", "waitlisted", "invited", "approved", "rejected", "withdrawn", "declined"] as const).map((k) => <option key={k} value={k}>{k[0]!.toUpperCase() + k.slice(1)}</option>)}</select></label>
          <Input className="w-56" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} placeholder="Search by name or username" aria-label="Search applications" /><Button type="submit" variant="outline">Search</Button>
        </form>
        <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
          <Textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} rows={2} placeholder="Reason for your decision (at least 5 characters). Kept in the audit trail; the member is not shown it." aria-label="Reason for the decision" />
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={legendary} onCheckedChange={(v) => setLegendary(v === true)} />Approve as Legendary</label>
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Own monthly limit ($, optional)</span><Input className="w-36" inputMode="decimal" value={capText} onChange={(e) => setCapText(e.target.value)} placeholder={money(d.programCapCents)} /></label>
        </div>
        <DataTable label="Founder applications" empty="No application matches." head={["Member", "Type", "Status", "Sent", "Message", "Notes", "Decided", ""]}
          rows={d.applications.map((a) => [<span key="m"><span className="font-semibold">{a.username ? `@${a.username}` : a.userId.slice(0, 8)}</span>{a.name ? <span className="block text-xs text-muted-foreground">{a.name}</span> : null}</span>, a.kind === "invitation" ? `Invitation${a.legendary ? " (Legendary)" : ""}` : "Application", APPLICATION_STATUS_LABEL[a.status], dateOnly(a.submittedAt),
            <span key="t" className="block max-w-xs whitespace-normal">{a.message ?? "—"}</span>, <span key="n" className="block max-w-[14rem] whitespace-normal text-xs">{[a.staff ? "Staff member" : null, a.kind === "application" && !a.phoneVerified ? "Phone not verified" : null, a.memberSince ? `Member since ${dateOnly(a.memberSince)}` : null, a.capCents !== null ? `Limit ${money(a.capCents)}` : null].filter(Boolean).join(" · ") || "—"}</span>,
            a.decidedAt ? <span key="d" className="block max-w-[14rem] whitespace-normal text-xs">{when(a.decidedAt)}{a.reason ? ` · ${a.reason}` : ""}</span> : "—",
            a.status === "pending" || a.status === "waitlisted" ? <span key="a" className="flex gap-1"><Button size="sm" disabled={!ok || decideM.isPending} title={ok ? undefined : "Write a reason first"} onClick={() => decideM.mutate({ applicationId: a.id, decision: "approve" })}>Approve</Button>{a.status === "pending" ? <Button size="sm" variant="outline" disabled={!ok || decideM.isPending} onClick={() => decideM.mutate({ applicationId: a.id, decision: "waitlist" })}>Waitlist</Button> : null}<Button size="sm" variant="outline" disabled={!ok || decideM.isPending} onClick={() => decideM.mutate({ applicationId: a.id, decision: "reject" })}>Reject</Button></span> : ""])} />
        <Pager page={d.page} pages={d.pages} onPage={(page) => setFilter({ ...filter, page })} />
      </Section>
      <Section title="Invite a member" about="The member gets a notification and becomes a Founder when they accept. Legendary Founder is given only here or on a founder's page, by you.">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Username</span><Input className="w-52" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="@username" /></label>
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Own monthly limit ($, optional)</span><Input className="w-36" inputMode="decimal" value={inviteCap} onChange={(e) => setInviteCap(e.target.value)} placeholder={money(d.programCapCents)} /></label>
          <label className="flex h-9 items-center gap-2 text-sm"><Checkbox checked={inviteLegendary} onCheckedChange={(v) => setInviteLegendary(v === true)} />Legendary Founder</label>
        </div>
        <Textarea value={inviteWhy} onChange={(e) => setInviteWhy(e.target.value)} maxLength={500} rows={2} placeholder="Reason for the invitation (at least 5 characters)" aria-label="Reason for the invitation" />
        <Button disabled={inviteM.isPending || name.trim().length < 2 || inviteWhy.trim().length < 5} onClick={() => inviteM.mutate()}>Send invitation</Button>
      </Section>
      <Section title="Enrollment settings" about="Opening applications does not switch on earnings, payouts or any other money feature.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Applications" value={d.open ? "Open" : "Closed"} tone={d.open ? "good" : undefined} />
          <Stat label="Enrollment limit" value={d.limit === null ? "Unlimited" : d.limit.toLocaleString()} note={d.placesLeft === null ? "No limit on Founders" : `${d.placesLeft.toLocaleString()} places left`} />
          <Stat label={`Budget for ${d.month}`} value={b.budgetCents === null ? "Not set" : money(b.budgetCents)} note={b.remainingCents === null ? `${money(b.spentCents)} earned by Founders this month` : `${money(b.spentCents)} earned · ${money(b.remainingCents)} remaining`} tone={b.over ? "bad" : undefined} />
        </div>
        <p className="text-sm">Enrollment link: <a className="font-semibold text-primary underline" href={JOIN_LINK}>{JOIN_LINK}</a> <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(JOIN_LINK).then(() => toast.success("Link copied"), () => toast.error("The link could not be copied.")); }}>Copy</Button></p>
        <Textarea value={setWhyText} onChange={(e) => setSetWhyText(e.target.value)} maxLength={500} rows={2} placeholder="Reason for the change (at least 5 characters)" aria-label="Reason for the settings change" />
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex h-9 items-center gap-2 text-sm"><Switch checked={d.open} disabled={!setOk || openM.isPending} onCheckedChange={(v) => openM.mutate(v)} aria-label="Applications open" />Applications open</label>
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Enrollment limit</span><Input className="w-32" inputMode="numeric" value={limitText} onChange={(e) => setLimitText(e.target.value)} placeholder={d.limit === null ? "Unlimited" : String(d.limit)} /></label>
          <Button variant="outline" disabled={!setOk || enrollM.isPending || !/^\d+$/.test(limitText.trim())} onClick={() => enrollM.mutate({ limit: Number(limitText.trim()) })}>Set limit</Button>
          <Button variant="outline" disabled={!setOk || enrollM.isPending || d.limit === null} onClick={() => enrollM.mutate({ limit: null })}>Make unlimited</Button>
          <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Monthly budget ($)</span><Input className="w-32" inputMode="decimal" value={budgetText} onChange={(e) => setBudgetText(e.target.value)} placeholder={b.budgetCents === null ? "Not set" : (b.budgetCents / 100).toString()} /></label>
          <Button variant="outline" disabled={!setOk || enrollM.isPending || dollars(budgetText) === null} onClick={() => enrollM.mutate({ budgetCents: dollars(budgetText) })}>Set budget</Button>
          <Button variant="outline" disabled={!setOk || enrollM.isPending || b.budgetCents === null} onClick={() => enrollM.mutate({ budgetCents: null })}>Clear budget</Button>
        </div>
        <p className="text-xs text-muted-foreground">The budget is a planning figure for your own view. It never blocks or changes what a Founder earns; each Founder's monthly limit does that.</p>
      </Section>
    </div>
  );
}

type Managed = { id: string; legendary: boolean; capCents: number | null; agreementNote: string | null; ownerSuspendedAt: string | null; ownerSuspendedReason: string | null; removedAt: string | null; removedReason: string | null };
/** Classification, individual limit, compensation note, suspension and removal for one founder. Shown on the founder's page. */
export function FounderManage({ founder, programCapCents, onChanged }: { founder: Managed; programCapCents: number | null; onChanged: () => void }) {
  const manage = useServerFn(manageFounderFn);
  const [why, setWhy] = useState(""), [capText, setCapText] = useState(""), [note, setNote] = useState(founder.agreementNote ?? "");
  const ok = why.trim().length >= 5;
  const m = useMutation({ mutationFn: (v: { action: "set_classification" | "set_monthly_cap" | "set_agreement_note" | "suspend" | "unsuspend" | "remove" | "restore"; legendary?: boolean; capCents?: number | null; note?: string }) => manage({ data: { founderId: founder.id, reason: why, ...v } }),
    onSuccess: (r) => { if (r.ok) { toast.success("Recorded"); setWhy(""); setCapText(""); onChanged(); } else toast.error(r.message); }, onError: (e: Error) => toast.error(e.message) });
  return (
    <Section title="Classification, limit and standing" about="Only you can change these. Each change needs a reason and is kept in the audit trail. None of them alters what was already earned.">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Classification" value={founder.legendary ? "Legendary Founder" : "Founder"} />
        <Stat label="Monthly limit" value={founder.capCents !== null ? money(founder.capCents) : programCapCents !== null ? money(programCapCents) : "Program limit"} note={founder.capCents !== null ? "Individual limit" : "Program limit"} />
        <Stat label="Suspended by you" value={founder.ownerSuspendedAt ? "Yes" : "No"} note={founder.ownerSuspendedAt ? `${when(founder.ownerSuspendedAt)} · ${founder.ownerSuspendedReason ?? ""}` : undefined} tone={founder.ownerSuspendedAt ? "warn" : undefined} />
        <Stat label="Removed" value={founder.removedAt ? "Yes" : "No"} note={founder.removedAt ? `${when(founder.removedAt)} · ${founder.removedReason ?? ""}` : undefined} tone={founder.removedAt ? "bad" : undefined} />
      </div>
      <Textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} rows={2} placeholder="Reason (at least 5 characters)" aria-label="Reason for the change" />
      <div className="flex flex-wrap items-end gap-2">
        <Button variant="outline" size="sm" disabled={!ok || m.isPending} onClick={() => m.mutate({ action: "set_classification", legendary: !founder.legendary })}>{founder.legendary ? "Change to Founder" : "Make Legendary Founder"}</Button>
        <label className="grid gap-1 text-sm"><span className="text-xs text-muted-foreground">Individual monthly limit ($)</span><Input className="w-36" inputMode="decimal" value={capText} onChange={(e) => setCapText(e.target.value)} /></label>
        <Button variant="outline" size="sm" disabled={!ok || m.isPending || dollars(capText) === null} onClick={() => m.mutate({ action: "set_monthly_cap", capCents: dollars(capText) })}>Set limit</Button>
        {founder.capCents !== null ? <Button variant="outline" size="sm" disabled={!ok || m.isPending} onClick={() => m.mutate({ action: "set_monthly_cap", capCents: null })}>Use the program limit</Button> : null}
        {founder.removedAt ? <Button variant="outline" size="sm" disabled={!ok || m.isPending} onClick={() => m.mutate({ action: "restore" })}>Restore to the program</Button> : <>
          <Button variant="outline" size="sm" disabled={!ok || m.isPending} onClick={() => m.mutate({ action: founder.ownerSuspendedAt ? "unsuspend" : "suspend" })}>{founder.ownerSuspendedAt ? "Lift suspension" : "Suspend"}</Button>
          <Button variant="destructive" size="sm" disabled={!ok || m.isPending} onClick={() => m.mutate({ action: "remove" })}>Remove from the program</Button></>}
      </div>
      <label className="grid gap-1 text-sm"><span className="text-xs font-semibold text-muted-foreground">Individual compensation agreement (shown to this Founder)</span><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} rows={3} placeholder="No individual agreement recorded." /></label>
      <Button variant="outline" size="sm" className="w-fit" disabled={!ok || m.isPending || note === (founder.agreementNote ?? "")} onClick={() => m.mutate({ action: "set_agreement_note", note })}>Save agreement note</Button>
    </Section>
  );
}
