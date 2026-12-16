import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SimpleTable, shortId, useRun, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getSafetyCenterFn, safetyStaffActFn } from "@/lib/safeExit.functions";
import { INCIDENT_LABELS, type SafetyIncident } from "@/lib/safeExit";

export const Route = createFileRoute("/admin_/pickup-safety")({
  component: PickupSafetyCenter,
  head: () => ({ meta: [
    { title: "Local Pickup Safety Center — PullBid Live" }, { name: "description", content: "Owner and Admin follow-up of PullBid Safe Exit confirmations and safety incidents." },
    { property: "og:title", content: "Local Pickup Safety Center — PullBid Live" }, { property: "og:description", content: "Staff safety follow-up for Local Pickup (testing)." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

function Act({ i, onDone }: { i: SafetyIncident; onDone: () => void }) {
  const act = useServerFn(safetyStaffActFn);
  const { busy, run } = useRun(onDone);
  const [note, setNote] = useState("");
  const go = (action: "acknowledge" | "assign_self" | "contact_attempt" | "escalate" | "resolve", done: string) =>
    run(async () => { const r = await act({ data: { incidentId: i.id, action, note: note.trim() || null } }); if (r.ok) setNote(""); return r; }, done);
  if (i.status === "resolved") return <span className="text-xs">{i.resolution}</span>;
  return (
    <div className="min-w-[260px] space-y-1">
      <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Contact attempt, outcome or resolution (kept on record)" className="min-h-[48px] text-xs" />
      <div className="flex flex-wrap gap-1">
        {i.status === "open" && <Button size="sm" disabled={busy} onClick={() => go("acknowledge", "Acknowledged.")}>Acknowledge</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => go("assign_self", "Assigned to you.")}>Assign to me</Button>
        <Button size="sm" variant="outline" disabled={busy || note.trim().length < 10} onClick={() => go("contact_attempt", "Contact attempt recorded.")}>Log contact</Button>
        <Button size="sm" variant="outline" disabled={busy || note.trim().length < 10} onClick={() => go("escalate", "Escalated.")}>Escalate</Button>
        <Button size="sm" variant="destructive" disabled={busy || note.trim().length < 10} onClick={() => go("resolve", "Resolved. The member's restriction for this appointment is lifted.")}>Resolve (verified)</Button>
      </div>
    </div>
  );
}

function PickupSafetyCenter() {
  const { user, loading } = useAuth();
  const read = useServerFn(getSafetyCenterFn);
  const { data, failed, reload } = useServerLoad(() => read(), !!user);
  const open = data?.incidents.filter((i) => i.status !== "resolved") ?? [];
  const rows = data?.rows ?? [];
  return (
    <AppShell>
      <section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <Link to="/admin/pickup-protection" className="text-sm text-primary">Pickup Protection Center</Link>
        <PageTitle icon={ShieldAlert} tone="gold" title="Local Pickup Safety Center" subtitle="Testing only. PullBid Live does not offer live monitoring or guaranteed response times. Anyone in immediate danger must call 911." />
        {!user ? <EmptyPanel title={loading ? "Loading…" : "Sign in as the Owner or an Admin"} />
          : !data ? <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Available to the Owner and Admins only, or couldn't load." : "Loading…"} /> : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <MetricCard label="Open incidents" value={String(open.length)} />
              <MetricCard label="Awaiting codes / armed" value={String(rows.filter((r) => r.status === "awaiting_code" || r.status === "armed").length)} />
              <MetricCard label="Pending confirmations" value={String(rows.filter((r) => r.status === "due").length)} />
              <MetricCard label="Locked (3 attempts)" value={String(rows.filter((r) => r.status === "locked").length)} />
              <MetricCard label="Confirmed safe" value={String(rows.filter((r) => r.status === "confirmed" || r.status === "recovered").length)} />
            </div>
            <Panel title="Incidents">
              <SimpleTable rows={data.incidents} rowKey={(i) => i.id} empty="No safety incidents." columns={[
                { head: "Opened", cell: (i) => when(i.createdAt) },
                { head: "Type", cell: (i) => INCIDENT_LABELS[i.kind] ?? i.kind },
                { head: "Member", cell: (i) => <div><p className="font-semibold">{i.who} {i.role ? `(${i.role})` : ""}</p>{i.contact.email && <p>{i.contact.email}</p>}{i.contact.phone && <p>{i.contact.phone}</p>}<p className="text-muted-foreground">Order {shortId(i.orderId)}</p></div> },
                { head: "Status", cell: (i) => <div><p className="font-semibold">{i.status}</p><p className="text-muted-foreground">{i.assignedTo ? "Assigned" : "Unassigned"}{i.acknowledgedAt ? ` · ack ${when(i.acknowledgedAt)}` : ""}</p></div> },
                { head: "History", cell: (i) => <ul className="space-y-0.5">{i.log.map((l) => <li key={l.id}>{when(l.createdAt)} · {l.action}{l.actor ? ` · ${l.actor}` : ""}{l.note ? ` — ${l.note}` : ""}</li>)}</ul> },
                { head: "Action", cell: (i) => <Act i={i} onDone={reload} /> },
              ]} />
            </Panel>
            <Panel title="Safe Exit confirmations">
              <SimpleTable rows={rows} rowKey={(r) => `${r.appointmentId}:${r.who}`} empty="No appointments with Safe Exit yet." columns={[
                { head: "Appointment", cell: (r) => when(r.startsAt) }, { head: "Member", cell: (r) => `${r.who} (${r.role})` },
                { head: "Status", cell: (r) => r.status }, { head: "Attempts left", cell: (r) => String(r.attemptsLeft) },
                { head: "Meeting ended", cell: (r) => when(r.meetingEndedAt) }, { head: "Order", cell: (r) => shortId(r.orderId) },
              ]} />
            </Panel>
          </>
        )}
      </section>
    </AppShell>
  );
}
