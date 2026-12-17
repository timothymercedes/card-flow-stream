import { PB_HUB_DEFERRED_REQUIREMENTS } from "@/lib/pbHubLaunch";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { useServerLoad } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { StaffCodeGate } from "@/components/security/StaffCodeGate";
import { getAddressProtectionFn, getLaunchReadinessFn, setAddressProtectionFn } from "@/lib/launchReadiness.functions";
import { honestStatus, launchVerdict, readinessCounts, READINESS_LABEL, DEVELOPMENT_LABEL, READINESS_STATUSES, SYSTEM_LABEL, systemsComplete, type ReadinessStatus } from "@/lib/launchReadiness";

export const Route = createFileRoute("/admin_/owner/launch-readiness")({
  component: LaunchReadiness,
  head: () => ({ meta: [
    { title: "Launch Readiness — PullBid Live" }, { name: "description", content: "Owner-only launch readiness checklist with recorded test evidence." },
    { property: "og:title", content: "Launch Readiness — PullBid Live" }, { property: "og:description", content: "Owner-only launch readiness checklist." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

const TONE: Record<ReadinessStatus, string> = {
  partial: "border-highlight/60 text-highlight", not_tested: "border-border text-muted-foreground", passed: "border-primary/50 text-primary", failed: "border-destructive/60 text-destructive",
  blocked: "border-highlight/60 text-highlight", ready: "border-gold/60 text-gold",
};
const KIND: Record<string, string> = { simulated: "Simulated", sandbox: "Real test-mode round trip", isolated: "Isolated test data", browser: "Checked on screen", "read-only": "Read-only check" };

/** The one release step that must follow publishing: buyer-address protection. Owner only; the server decides. */
function AddressProtection() {
  const read = useServerFn(getAddressProtectionFn), write = useServerFn(setAddressProtectionFn);
  const [state, setState] = useState<{ available: boolean; on: boolean } | null>(null);
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { read().then(setState).catch(() => setState({ available: false, on: false })); }, [read]);
  if (!state?.available) return null;
  async function change(on: boolean) {
    setBusy(true); setNote("");
    try {
      const r = await write({ data: on ? { on, confirm: "I have published the updated screens" } : { on } });
      if (r.ok) { setState({ available: true, on: r.on }); setNote(r.on ? "Protection is on." : "Protection is off."); } else setNote(r.message);
    } catch { setNote("The step could not run."); } finally { setBusy(false); }
  }
  return <Panel>
    <p className="text-sm font-semibold" data-testid="address-protection-state">Buyer-address protection: {state.on ? "On" : "Off"}</p>
    <p className="mt-1 text-xs text-muted-foreground">Switch it on only after the updated order screens are published; the screens published before that read addresses the old way and would stop showing orders. Switching it off restores the earlier behaviour and removes nothing.</p>
    {!state.on && <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="mt-0.5" /><span>I have published the updated screens</span></label>}
    <button type="button" disabled={busy || (!state.on && !published)} onClick={() => change(!state.on)} className="mt-2 rounded-md border border-input px-3 py-1.5 text-sm font-semibold disabled:opacity-50">{state.on ? "Switch protection off" : "Switch protection on"}</button>
    {note && <p role="status" className="mt-1 text-xs">{note}</p>}
  </Panel>;
}

function LaunchReadiness() {
  const { user, loading } = useAuth();
  return <AppShell>{loading ? <p role="status">Checking sign-in…</p> : !user ? <p role="alert" className="p-6">Sign in with your Team Testing Owner account.</p> : <StaffCodeGate><LaunchReadinessContent /></StaffCodeGate>}</AppShell>;
}
function LaunchReadinessContent() {
  const { user, loading } = useAuth();
  const load = useServerFn(getLaunchReadinessFn);
  const { data, failed } = useServerLoad(() => load(), !!user);
  const [status, setStatus] = useState<ReadinessStatus | "all">("all");
  const [phase, setPhase] = useState("all");
  const rows = useMemo(() => (data?.rows ?? []).map((r) => ({ ...r, status: honestStatus(r) })), [data]);
  const phases = useMemo(() => Array.from(new Set(rows.map((r) => r.phase))), [rows]);
  const shown = rows.filter((r) => (status === "all" || r.status === status) && (phase === "all" || r.phase === phase));
  const counts = readinessCounts(rows);
  const verdict = launchVerdict(rows);
  return <section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <div className="flex flex-wrap gap-4"><Link to="/admin" className="text-sm text-primary">Owner Portal</Link></div>
    <PageTitle icon={ClipboardCheck} tone="gold" title="Launch Readiness" subtitle="Owner only. Every status below comes from a recorded test, never from an assumption." />
    {loading || (user && data === undefined && !failed) ? <p role="status" className="text-sm text-muted-foreground">Loading…</p>
      : !user || failed || data === null || !data ? <EmptyPanel role="alert" tone="error" title="Owner only">This page is available to the Owner.</EmptyPanel>
      : <>
        <Panel>
          <p className="text-sm font-semibold" data-testid="verdict">{verdict.ready ? "Ready to launch." : `Not ready to launch: ${verdict.reason}.`}</p>
          <p className="mt-1 text-xs text-muted-foreground">Recorded {new Date(data.generatedAt).toLocaleString()} · {data.environment} · version {data.commit}. "Ready for Production" is set only after your approval.</p>
        </Panel>
        {data.systems && data.systems.length > 0 && <Panel>
          <h2 className="font-semibold" data-testid="systems-total">Launch systems: {systemsComplete(data.systems)} of {data.systems.length} complete</h2>
          <p className="mt-1 text-xs text-muted-foreground">Checks passed: {counts.passed} of {rows.length}. A system is complete only when everything that can be tested before release has passed on recorded evidence.</p>
          <ul className="mt-3 divide-y divide-border/60">
            {data.systems.map((s) => <li key={s.n} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2">
              <div className="min-w-0"><p className="text-sm font-semibold">{s.n}. {s.name}</p><p className="text-xs text-muted-foreground">{s.remaining}</p></div>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${s.status === "complete" ? "border-primary/50 text-primary" : s.status === "failed" ? "border-destructive/60 text-destructive" : "border-highlight/60 text-highlight"}`}>{SYSTEM_LABEL[s.status]}</span>
            </li>)}
          </ul>
        </Panel>}
        <Panel><h2 className="font-semibold">PB Store — deferred to Phase 2</h2><p className="mt-2 text-sm">The original 79-check and 18-system trackers remain unchanged. Deferral is not a new pass. PB Store purchases are closed; shared tax, security and payment requirements still apply to Phase 1.</p><ul className="mt-2 list-inside list-disc text-sm">{PB_HUB_DEFERRED_REQUIREMENTS.map(x => <li key={x}>{x}</li>)}</ul><Link to="/admin/owner/pb-hub" className="mt-3 inline-block text-sm font-semibold text-primary">Private PB Store management</Link></Panel>
        <AddressProtection />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {READINESS_STATUSES.map((s) => <MetricCard key={s} label={READINESS_LABEL[s]} value={counts[s]} />)}
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as ReadinessStatus | "all")} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            <option value="all">All statuses</option>{READINESS_STATUSES.map((s) => <option key={s} value={s}>{READINESS_LABEL[s]}</option>)}
          </select>
          <select aria-label="Area" value={phase} onChange={(e) => setPhase(e.target.value)} className="h-9 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="all">All areas</option>{phases.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <p className="self-center text-xs text-muted-foreground">{shown.length} of {rows.length} checks</p>
        </div>
        <ul className="space-y-2">
          {shown.map((r) => <li key={r.id} className="pb-panel min-w-0 p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{r.phase}</p><p className="font-semibold">{r.item}</p></div>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${TONE[r.status]}`}>{READINESS_LABEL[r.status]}</span>
            </div>
            {r.evidence && <p className="mt-2 text-sm"><span className="font-semibold">Evidence: </span>{r.evidence}</p>}
            {r.blocker && <p className="mt-1 text-sm text-highlight"><span className="font-semibold">Blocker: </span>{r.blocker}</p>}
            {r.development && <p className="mt-1 text-sm"><span className="font-semibold">Development: </span>{DEVELOPMENT_LABEL[r.development]}</p>}
            {r.ownerAction && <p className="mt-1 text-sm"><span className="font-semibold">Next action: </span>{r.ownerAction}</p>}
            {r.dependency && <p className="mt-1 text-sm text-muted-foreground"><span className="font-semibold">Depends on: </span>{r.dependency}</p>}
            <p className="mt-2 text-xs text-muted-foreground">{[r.kind ? KIND[r.kind] : null, r.date, r.environment, r.commit ? `version ${r.commit}` : null].filter(Boolean).join(" · ") || "No test recorded"}</p>
          </li>)}
          {!shown.length && <EmptyPanel compact title="No checks match these filters" />}
        </ul>
      </>}
  </section>;
}
