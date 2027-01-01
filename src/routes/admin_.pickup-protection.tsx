import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { refundPickupFn } from "@/lib/pickupCheckout.functions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProgrammeNotice, SimpleTable, StaffCodePrompt, shortId, useRun, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { decidePickupCaseFn, getPickupStaffFn, reviewPickupSuspensionFn } from "@/lib/pickupCenter.functions";
import { grantRescheduleFn, requireReverificationFn } from "@/lib/pickupSelling.functions";
import { CASE_LABELS, money, type StaffAppointment, type StaffCase, type StaffSuspension } from "@/lib/pickupCenter";

export const Route = createFileRoute("/admin_/pickup-protection")({
  validateSearch: (s: Record<string, unknown>): { view?: string } => (typeof s["view"] === "string" ? { view: s["view"] } : {}),
  component: PickupProtectionCenter,
  head: () => ({ meta: [
    { title: "Pickup Protection Center — PullBid Live" }, { name: "description", content: "Owner and Admin review of Local Pickup reports, financial holds, penalties and suspensions." },
    { property: "og:title", content: "Pickup Protection Center — PullBid Live" }, { property: "og:description", content: "Staff review tools for protected Local Pickup." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

/** One more reschedule for one person on one pickup, approved by staff with a written reason (kept on record). */
function GrantReschedule({ a, onDone }: { a: StaffAppointment; onDone: () => void }) {
  const grant = useServerFn(grantRescheduleFn);
  const { busy, run } = useRun(onDone);
  const [reason, setReason] = useState(""), [who, setWho] = useState<"buyer" | "seller">("buyer"), [waive, setWaive] = useState(false);
  const userId = who === "buyer" ? a.buyerId : a.sellerId;
  return (
    <div className="min-w-[240px] space-y-1">
      <Textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why another reschedule is fair (kept on record)" className="min-h-[48px] text-xs" />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="Who may reschedule" className="rounded-md border border-border bg-background px-2 py-1" value={who} onChange={(e) => setWho(e.target.value as "buyer" | "seller")}><option value="buyer">Buyer</option><option value="seller">Seller</option></select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Allow inside 12 hours</label>
        <Button size="sm" disabled={busy || !userId || reason.trim().length < 5} onClick={() => run(async () => { const r = await grant({ data: { orderId: a.orderId, userId: userId!, reason, waiveNotice: waive } }); if (r.ok) setReason(""); return r; }, "One more reschedule approved.")}>Approve</Button>
      </div>
    </div>
  );
}
/** Requires a member to pass the ID check again before any further pickup step. */
function Reverify({ userId, onDone }: { userId: string; onDone: () => void }) {
  const require = useServerFn(requireReverificationFn);
  const { busy, run } = useRun(onDone);
  const [note, setNote] = useState(""), [kind, setKind] = useState<"fraud_suspected" | "revoked">("fraud_suspected");
  return (
    <div className="min-w-[220px] space-y-1">
      <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Reason (kept on record)" className="min-h-[48px] text-xs" />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="Reason type" className="rounded-md border border-border bg-background px-2 py-1" value={kind} onChange={(e) => setKind(e.target.value as "fraud_suspected" | "revoked")}><option value="fraud_suspected">Suspected fraud</option><option value="revoked">Verification revoked</option></select>
        <Button size="sm" variant="outline" disabled={busy || note.trim().length < 5} onClick={() => run(async () => { const r = await require({ data: { userId, kind, note } }); if (r.ok) setNote(""); return r; }, "A new ID check is now required.")}>Require new ID check</Button>
      </div>
    </div>
  );
}

const VIEWS: [string, string][] = [["open", "Open cases"], ["buyer", "Buyer no-shows"], ["seller", "Seller no-shows"], ["rejections", "Rejections"], ["safety", "Safety reports"], ["decided", "Decided cases"],
  ["holds", "Financial Holds"], ["penalties", "Penalties"], ["compensation", "Compensation"], ["strikes", "Strikes"], ["suspensions", "Suspensions"], ["appointments", "Appointments"], ["activity", "Activity record"]];

function Decide({ c, onDone }: { c: StaffCase; onDone: () => void }) {
  const decide = useServerFn(decidePickupCaseFn);
  const { busy, run } = useRun(onDone);
  const [reason, setReason] = useState("");
  const go = (decision: "confirmed" | "dismissed") => run(() => decide({ data: { caseId: c.id, decision, reason } }), decision === "confirmed" ? "Report confirmed." : "Report dismissed.");
  return (
    <div className="min-w-[220px] space-y-1">
      <Textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the decision (kept on record)" className="min-h-[56px] text-xs" />
      <div className="flex gap-1">
        <Button size="sm" disabled={busy || reason.trim().length < 10} onClick={() => go("confirmed")}>Confirm</Button>
        <Button size="sm" variant="outline" disabled={busy || reason.trim().length < 10} onClick={() => go("dismissed")}>Dismiss</Button>
      </div>
    </div>
  );
}
/** Sends a refund a decided case calls for, in parts. Nothing is recorded unless the card processor confirms it; no part can exceed what was paid. */
function RefundForm({ onDone }: { onDone: () => void }) {
  const refund = useServerFn(refundPickupFn);
  const { busy, run } = useRun(onDone);
  const [orderId, setOrderId] = useState(""); const [item, setItem] = useState(""); const [fee, setFee] = useState(""); const [processing, setProcessing] = useState("");
  const [tax, setTax] = useState<"all" | "none">("all"); const [reason, setReason] = useState(""); const [key, setKey] = useState(() => crypto.randomUUID());
  const c = (v: string) => Math.round(Number(v || 0) * 100);
  const valid = /^[0-9a-f-]{36}$/i.test(orderId.trim()) && [item, fee, processing].every((v) => /^\d*(\.\d{0,2})?$/.test(v)) && reason.trim().length >= 10 && (c(item) + c(fee) + c(processing) > 0 || tax === "all");
  return (
    <div className="space-y-2 text-xs">
      <p className="text-muted-foreground">Use the full order number from the case. A buyer no-show keeps the penalty (the protection fee counts toward it) and returns all sales tax; a seller no-show returns everything, card processing included.</p>
      <Input placeholder="Order ID" value={orderId} onChange={(e) => setOrderId(e.target.value)} aria-label="Order ID" />
      <div className="grid gap-2 sm:grid-cols-4">
        <Input inputMode="decimal" placeholder="Item $" value={item} onChange={(e) => setItem(e.target.value)} aria-label="Item amount to refund in dollars" />
        <Input inputMode="decimal" placeholder="Protection fee $" value={fee} onChange={(e) => setFee(e.target.value)} aria-label="Protection fee to refund in dollars" />
        <Input inputMode="decimal" placeholder="Card processing $" value={processing} onChange={(e) => setProcessing(e.target.value)} aria-label="Card processing to refund in dollars" />
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={tax} onChange={(e) => setTax(e.target.value as "all" | "none")} aria-label="Sales tax">
          <option value="all">Return all sales tax</option><option value="none">Keep sales tax as it is</option>
        </select>
      </div>
      <Textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Reason, with the case it follows (kept on record)" className="min-h-[56px] text-xs" />
      <Button size="sm" disabled={busy || !valid} onClick={async () => {
        if (await run(() => refund({ data: { orderId: orderId.trim(), merchandiseCents: c(item), feeCents: c(fee), processingCents: c(processing), tax, reason, key } }), "Refund sent and recorded.")) { setItem(""); setFee(""); setProcessing(""); setReason(""); setKey(crypto.randomUUID()); }
      }}>Send refund</Button>
    </div>
  );
}
function Review({ s, onDone }: { s: StaffSuspension; onDone: () => void }) {
  const review = useServerFn(reviewPickupSuspensionFn);
  const { busy, run } = useRun(onDone);
  const [note, setNote] = useState("");
  if (s.liftedAt) return <span>Lifted {when(s.liftedAt)}</span>;
  return (
    <div className="min-w-[220px] space-y-1">
      <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Review note (kept on record)" className="min-h-[56px] text-xs" />
      <div className="flex gap-1">
        <Button size="sm" disabled={busy || note.trim().length < 10} onClick={() => run(() => review({ data: { userId: s.userId, lift: true, note } }), "Suspension lifted.")}>Lift</Button>
        <Button size="sm" variant="outline" disabled={busy || note.trim().length < 10} onClick={() => run(() => review({ data: { userId: s.userId, lift: false, note } }), "Suspension kept.")}>Keep</Button>
      </div>
    </div>
  );
}

function PickupProtectionCenter() {
  const { user, loading } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const read = useServerFn(getPickupStaffFn);
  const { data, failed, needsStaffCode, reload } = useServerLoad(() => read(), !!user);
  const view = VIEWS.some(([k]) => k === search.view) ? search.view! : "open";
  const cases = (rows: StaffCase[], decide: boolean) => (
    <SimpleTable rows={rows} rowKey={(c) => c.id} empty="Nothing here." columns={[
      { head: "Opened", cell: (c) => when(c.createdAt) }, { head: "Type", cell: (c) => CASE_LABELS[c.kind] }, { head: "Item", cell: (c) => `${c.title} · ${shortId(c.orderId)}` },
      { head: "Reported by / against", cell: (c) => `${shortId(c.reportedBy)} / ${shortId(c.against)}` },
      { head: "Report", cell: (c) => [c.reason, c.statement].filter(Boolean).join(" — ") || "—" },
      { head: "Response", cell: (c) => c.response ?? (c.respondBy ? `Due ${when(c.respondBy)}` : "—") },
      decide ? { head: "Decision", cell: (c) => <Decide c={c} onDone={reload} /> } : { head: "Outcome", cell: (c) => `${c.status}${c.decisionReason ? ` — ${c.decisionReason}` : ""}` },
    ]} />
  );
  return (
    <AppShell>
      <section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <Link to="/admin" className="text-sm text-primary">Administration</Link>
        <Link to="/admin/pickup-safety" className="ml-4 text-sm font-semibold text-gold">Safety Center (Safe Exit)</Link>
        <PageTitle icon={ShieldCheck} tone="gold" title="Pickup Protection Center" subtitle="Every report is decided by a person. Confirming a no-show applies the approved penalty; nothing is automatic." />
        {!user ? <EmptyPanel title={loading ? "Loading…" : "Sign in as the Owner or an Admin"} />
          : data === null ? <p role="alert" className="pb-panel p-6 text-sm">The Pickup Protection Center is available to the Owner and Admins only.</p>
          : !data && needsStaffCode ? <StaffCodePrompt onRetry={reload} />
          : !data ? <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load the queue" : "Loading…"} /> : (() => {
            const open = data.cases.filter((c) => c.status === "awaiting_response" || c.status === "under_review");
            const known = data.state.installed;
            return (
              <>
                <ProgrammeNotice state={data.state} />
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <MetricCard label="Open cases" value={known ? open.length : null} />
                  <MetricCard label="Financial Holds" value={known ? data.holds.length : null} />
                  <MetricCard label="Active suspensions" value={known ? data.suspensions.filter((s) => !s.liftedAt).length : null} />
                  <MetricCard label="Upcoming appointments" value={known ? data.appointments.length : null} />
                </div>
                <Tabs value={view} onValueChange={(v) => navigate({ to: ".", search: { view: v }, replace: true })}>
                  <TabsList className="flex h-auto flex-wrap justify-start">{VIEWS.map(([k, label]) => <TabsTrigger key={k} value={k}>{label}</TabsTrigger>)}</TabsList>
                  <TabsContent value="open"><Panel title="Waiting for a decision">{cases(open, true)}</Panel></TabsContent>
                  <TabsContent value="buyer"><Panel title="Buyer no-show reports">{cases(data.cases.filter((c) => c.kind === "no_show_buyer"), false)}</Panel></TabsContent>
                  <TabsContent value="seller"><Panel title="Seller no-show reports">{cases(data.cases.filter((c) => c.kind === "no_show_seller"), false)}</Panel></TabsContent>
                  <TabsContent value="rejections"><Panel title="Items rejected at inspection">{cases(data.cases.filter((c) => c.kind === "rejection"), false)}</Panel></TabsContent>
                  <TabsContent value="safety"><Panel title="Safety reports">{cases(data.cases.filter((c) => c.kind === "safety"), false)}</Panel></TabsContent>
                  <TabsContent value="decided"><Panel title="Decided cases">{cases(data.cases.filter((c) => c.status === "confirmed" || c.status === "dismissed"), false)}</Panel></TabsContent>
                  <TabsContent value="holds"><Panel title="Financial Holds">
                    <SimpleTable rows={data.holds} rowKey={(h) => h.orderId} empty="No payments are on hold." columns={[
                      { head: "Held since", cell: (h) => when(h.heldAt) }, { head: "Item", cell: (h) => `${h.title} · ${shortId(h.orderId)}` }, { head: "Why", cell: (h) => h.reason.replace("_", " ") }, { head: "Merchandise", right: true, cell: (h) => money(h.merchandiseCents) },
                    ]} /></Panel>
                    <div className="mt-4"><Panel title="Refund a pickup payment (test payments only)"><RefundForm onDone={reload} /></Panel></div></TabsContent>
                  <TabsContent value="penalties"><Panel title="Confirmed no-show penalties">
                    <SimpleTable rows={data.penalties} rowKey={(p) => p.id} empty="No penalties." columns={[
                      { head: "Date", cell: (p) => when(p.createdAt) }, { head: "Responsible", cell: (p) => `${p.responsible} ${shortId(p.responsibleId)}` }, { head: "Merchandise", right: true, cell: (p) => money(p.merchandiseCents) },
                      { head: "Penalty", right: true, cell: (p) => money(p.penaltyCents) }, { head: "Fee counted", right: true, cell: (p) => money(p.feeOffsetCents) }, { head: "Merchandise refund", right: true, cell: (p) => money(p.refundMerchandiseCents) },
                      { head: "Collected", right: true, cell: (p) => money(p.collectedCents) },
                    ]} /></Panel></TabsContent>
                  <TabsContent value="compensation"><Panel title="Compensation paid from collected penalties">
                    <SimpleTable rows={data.penalties} rowKey={(p) => p.id} empty="No compensation." columns={[
                      { head: "Date", cell: (p) => when(p.createdAt) }, { head: "Affected member", cell: (p) => shortId(p.affectedId) }, { head: "Collected", right: true, cell: (p) => money(p.collectedCents) },
                      { head: "To the member (wallet)", right: true, cell: (p) => money(p.compensatedCents) }, { head: "PullBid Live", right: true, cell: (p) => money(p.revenueCents) },
                      { head: "Not yet collected", right: true, cell: (p) => money(p.penaltyCents - p.collectedCents) },
                    ]} /></Panel></TabsContent>
                  <TabsContent value="strikes"><Panel title="Strikes">
                    <SimpleTable rows={data.strikes} rowKey={(s) => s.id} empty="No strikes." columns={[
                      { head: "Date", cell: (s) => when(s.createdAt) }, { head: "Member", cell: (s) => shortId(s.userId) }, { head: "Reason", cell: (s) => s.reason }, { head: "Status", cell: (s) => (s.voided ? "Voided" : "Counts") },
                      { head: "ID check", cell: (s) => <Reverify userId={s.userId} onDone={reload} /> },
                    ]} /></Panel></TabsContent>
                  <TabsContent value="suspensions"><Panel title="Local Pickup suspensions">
                    <SimpleTable rows={data.suspensions} rowKey={(s) => s.userId} empty="No suspensions." columns={[
                      { head: "Since", cell: (s) => when(s.suspendedAt) }, { head: "Member", cell: (s) => shortId(s.userId) }, { head: "Strikes", right: true, cell: (s) => s.strikeCount },
                      { head: "Last review", cell: (s) => (s.reviewedAt ? `${when(s.reviewedAt)} — ${s.reviewNote ?? ""}` : "Not reviewed") }, { head: "Review", cell: (s) => <Review s={s} onDone={reload} /> },
                    ]} /></Panel></TabsContent>
                  <TabsContent value="appointments"><Panel title="Proposed and confirmed appointments">
                    <SimpleTable rows={data.appointments} rowKey={(a) => a.id} empty="No appointments." columns={[
                      { head: "When", cell: (a) => when(a.startsAt) }, { head: "Item", cell: (a) => `${a.title} · ${shortId(a.orderId)}` }, { head: "Status", cell: (a) => a.status },
                      { head: "Approve another reschedule", cell: (a) => <GrantReschedule a={a} onDone={reload} /> },
                    ]} /></Panel></TabsContent>
                  <TabsContent value="activity"><Panel title="Latest recorded steps">
                    <SimpleTable rows={data.events} rowKey={(e) => e.id} empty="Nothing recorded." columns={[
                      { head: "When", cell: (e) => when(e.createdAt) }, { head: "Order", cell: (e) => shortId(e.orderId) }, { head: "Member", cell: (e) => shortId(e.userId) }, { head: "Step", cell: (e) => e.kind.replace("_", " ") },
                      { head: "Distance", right: true, cell: (e) => (e.distanceFt == null ? "—" : `${Math.round(e.distanceFt)} ft`) },
                    ]} /></Panel></TabsContent>
                </Tabs>
              </>
            );
          })()}
      </section>
    </AppShell>
  );
}
