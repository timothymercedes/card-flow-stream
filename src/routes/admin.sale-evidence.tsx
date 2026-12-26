import { PagedRecords } from '@/components/admin/ManagementKit';
import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { SOURCE_LABEL, VIDEO_RETENTION_DAYS, recorded, type CaptureSource } from "@/lib/saleEvidence";
import { fetchEvidenceBlob } from "@/lib/saleEvidenceCapture";
import { adminEvidenceAction, adminEvidenceDetail, adminSearchEvidence, type AdminEvidenceDetail, type AdminEvidenceRow, type EvidenceActionInput } from "@/lib/saleEvidence.functions";

type View = "search" | "missing" | "requests";
export const Route = createFileRoute("/admin/sale-evidence")({
  validateSearch: (s: Record<string, unknown>): { view?: View; order?: string } => {
    const view = s["view"]; const order = s["order"];
    return { ...(view === "missing" || view === "requests" ? { view } : {}), ...(typeof order === "string" && /^[0-9a-f-]{36}$/i.test(order) ? { order } : {}) };
  },
  head: () => ({ meta: [{ title: "Live sale evidence — Staff" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

const MONEY: Record<string, [string, "cents" | "dollars"]> = {
  amount: ["Order amount", "dollars"], shipping_amount: ["Shipping (part of order amount)", "dollars"], tax_cents: ["Sales tax", "cents"], platform_fee_cents: ["Buyer fee", "cents"],
  buyer_processing_fee_cents: ["Buyer processing fee", "cents"], insurance_fee_cents: ["Shipping protection", "cents"], final_charged_total_cents: ["Total charged", "cents"],
  refunded_amount: ["Refunded", "dollars"], refunded_tax_cents: ["Refunded tax", "cents"], commission_amount: ["Commission", "dollars"], seller_processing_fee_cents: ["Seller processing fee", "cents"],
  seller_payout_amount: ["Seller earnings", "dollars"], payout_paid_amount_cents: ["Paid out", "cents"], label_cost_cents: ["Label cost", "cents"], shipping_margin_cents: ["Shipping margin", "cents"],
};
const chip = (s: string) => `rounded-full px-2 py-0.5 text-[10px] font-bold ${s === "verified" ? "bg-emerald-500/15 text-emerald-400" : s === "missing" || s === "failed" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`;
const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "—");

function Page() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view: View = search.view ?? "search";
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminEvidenceRow[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<AdminEvidenceDetail | null>(null);
  const find = useServerFn(adminSearchEvidence);
  const open = useServerFn(adminEvidenceDetail);

  async function run(v: View, term: string) {
    setBusy(true); setNote(null);
    try { const r = await find({ data: { q: term, view: v } }); setRows(r.rows); setNote(r.error ?? (r.rows.length ? null : "Nothing found.")); }
    catch (e) { setRows([]); setNote(e instanceof Error ? e.message : "Search is unavailable."); }
    setBusy(false);
  }
  async function load(orderId: string) {
    try { setDetail(await open({ data: { orderId } })); } catch (e) { setDetail(null); toast.error(e instanceof Error ? e.message : "Could not open that sale."); }
  }
  useEffect(() => { if (user && view !== "search") void run(view, ""); else setRows([]); }, [user, view]);
  useEffect(() => { if (user && search.order) void load(search.order); else setDetail(null); }, [user, search.order]);

  if (!user) return <AppShell><p className="px-6 py-16 text-center text-sm text-muted-foreground">Sign in with a staff account to continue.</p></AppShell>;
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-6xl px-4 py-4">
        <div className="pb-hero flex flex-wrap items-end justify-between gap-2 p-4 sm:p-5">
          <div><h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Live sale evidence</h1><p className="mt-1 text-sm text-muted-foreground">Photos, sale clips, case history and stored order amounts. Every search and view is logged.</p></div>
          <Link to="/admin" className="text-xs font-semibold text-primary">Back to staff portal</Link>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {([["search", "Search"], ["missing", "Missing evidence"], ["requests", "Video removal requests"]] as const).map(([v, l]) => (
            <button key={v} onClick={() => navigate({ to: ".", search: v === "search" ? {} : { view: v } })} className={`rounded-full px-3 py-1.5 text-xs font-bold ${view === v ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground ring-1 ring-border/60"}`}>{l}</button>
          ))}
        </div>
        {view === "search" && (
          <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); void run("search", q); }}>
            <label className="sr-only" htmlFor="ev-q">Order number, seller username, show ID or dispute ID</label>
            <input id="ev-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order number, seller username, show ID or dispute ID" className="rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
            <button disabled={busy} className="rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60">{busy ? "Searching…" : "Search"}</button>
          </form>
        )}
        {note && <p className="mt-3 text-sm text-muted-foreground" role="status">{note}</p>}
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <ul className="space-y-2">
            <PagedRecords rows={rows} as="li" label="sales">{(page) => page.map((r) => (
              <li key={r.orderId}>
                <button onClick={() => navigate({ to: ".", search: (p) => ({ ...p, order: r.orderId }) })} className={`w-full rounded-xl border p-3 text-left ${search.order === r.orderId ? "border-primary" : "border-border/60"} bg-card`}>
                  <p className="truncate text-sm font-bold">{r.title}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{r.orderNumber} · {fmt(r.createdAt)}</p>
                  <p className="text-[11px] text-muted-foreground">Seller @{r.seller ?? "?"} · Buyer @{r.buyer ?? "?"}</p>
                  <p className="mt-1 flex flex-wrap gap-1"><span className={chip(r.photoStatus)}>Photo: {r.photoStatus}</span><span className={chip(r.videoStatus)}>Clip: {r.videoStatus}</span>{r.caseCount > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">{r.caseCount} case{r.caseCount === 1 ? "" : "s"}</span>}</p>
                </button>
              </li>
            ))}</PagedRecords>
          </ul>
          {detail && <Detail d={detail} reload={() => load(String(detail.order["id"]))} />}
        </div>
      </div>
    </AppShell>
  );
}

function Media({ id, kind }: { id: string; kind: "photo" | "video" }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function show() { setState("loading"); const b = await fetchEvidenceBlob(id); if (!b) return setState("failed"); setUrl(URL.createObjectURL(b)); setState("idle"); }
  if (url) return kind === "photo" ? <StorageImage src={url} alt="Sale evidence" className="mt-2 max-h-80 rounded-lg object-contain" /> : <StorageVideo src={url} controls playsInline className="mt-2 max-h-80 w-full rounded-lg bg-black" />;
  return <button onClick={show} className="mt-2 rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold">{state === "loading" ? "Loading…" : state === "failed" ? "Unavailable — try again" : kind === "photo" ? "View photo" : "Play clip"}</button>;
}

function Detail({ d, reload }: { d: AdminEvidenceDetail; reload: () => void }) {
  const act = useServerFn(adminEvidenceAction);
  const [text, setText] = useState("");
  const [holdType, setHoldType] = useState<"legal_hold" | "preservation_request">("preservation_request");
  const canDecide = d.tier === "owner" || d.tier === "admin";
  const orderId = String(d.order["id"]);
  const video = d.evidence.find((e) => e.kind === "video" && (e.status === "verified" || e.status === "stored"));
  const openCase = d.cases.some((c) => c.open);
  const removal = d.deliveryConfirmedAt ? new Date(new Date(d.deliveryConfirmedAt).getTime() + VIDEO_RETENTION_DAYS * 86_400_000) : null;

  async function go(input: EvidenceActionInput, done: string) {
    const r = await act({ data: input }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "That action was refused." }));
    if (!r.ok) return toast.error(r.error ?? "That action was refused.");
    toast.success(r.result === "cancelled_new_case" ? "Request cancelled: a case was opened or reopened." : done);
    setText(""); reload();
  }
  const Box = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="rounded-xl border border-border/60 bg-card p-3"><h2 className="text-sm font-bold">{title}</h2><div className="mt-2 text-[12px]">{children}</div></section>;

  return (
    <div className="space-y-3" data-testid="evidence-detail">
      <Box title={`${d.order["title"] ?? "Live sale"} · ${d.order["order_number"] ?? ""}`}>
        <p className="text-muted-foreground">Seller @{d.order["seller"]} · Buyer @{d.order["buyer"]} · {fmt(String(d.order["created_at"]))}</p>
        <p className="text-muted-foreground">Payment: {String(d.order["payment_status"] ?? "Not recorded")} · Shipping: {String(d.order["shipping_status"] ?? "Not recorded")}</p>
      </Box>
      <Box title="Evidence">
        {d.evidence.length === 0 && <p className="text-muted-foreground">No evidence was recorded for this sale.</p>}
        <ul className="space-y-2">
          {d.evidence.map((e) => (
            <li key={e.id} className="rounded-lg bg-muted/40 p-2">
              <p className="font-semibold">{SOURCE_LABEL[e.source as CaptureSource] ?? e.source} <span className={chip(e.status)}>{e.status}</span></p>
              <p className="text-[11px] text-muted-foreground">Captured {fmt(e.capturedAt)} · Verified {fmt(e.verifiedAt)}{e.bytes ? ` · ${(e.bytes / 1024).toFixed(0)} KB` : ""}{e.flags.length ? ` · flagged: ${e.flags.join(", ")}` : ""}</p>
              {e.failure && <p className="text-[11px] text-destructive">Reason: {e.failure}</p>}
              {e.deletedAt && <p className="text-[11px] text-muted-foreground">Video removed {fmt(e.deletedAt)} ({e.deletionMode === "retention" ? "normal schedule" : "approved request"})</p>}
              {(e.status === "verified" || e.status === "stored") && <Media id={e.id} kind={e.kind} />}
            </li>
          ))}
        </ul>
        {d.order["legacy_photo"] && <p className="mt-2 text-[11px] text-muted-foreground">Earlier listing/show picture on this order (not sale evidence): <a className="text-primary underline" href={String(d.order["legacy_photo"])} target="_blank" rel="noreferrer">open</a></p>}
      </Box>
      <Box title="Stored order amounts (read-only)">
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5">
          {Object.entries(MONEY).filter(([k]) => k in d.order).map(([k, [label, unit]]) => <div key={k} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-mono">{recorded(d.order[k] as number | null, unit)}</dd></div>)}
        </dl>
        <p className="mt-2 text-[10px] text-muted-foreground">Shown exactly as saved on the order; nothing here is recalculated or editable.</p>
      </Box>
      <Box title="Video retention and case history">
        <p>{d.deliveryConfirmedAt ? `Delivery confirmed ${fmt(d.deliveryConfirmedAt)}.` : "Delivery not yet confirmed by the carrier or the buyer — the 5-day countdown has not started."}</p>
        <p className="mt-1">{d.cases.length ? "This order has case history: its video is never removed automatically and needs two approvals." : removal ? `With no case history, the video becomes eligible for removal on ${removal.toLocaleString()}.` : "No case history."}</p>
        <ul className="mt-2 space-y-1">{d.cases.map((c) => <li key={c.id} className="font-mono text-[11px]">{c.type} · {c.id.slice(0, 8)} · {c.status} · {c.open ? "OPEN" : "closed"}</li>)}</ul>
        {d.holds.map((h) => (
          <div key={h.id} className="mt-2 rounded-lg bg-muted/40 p-2">
            <p className="font-semibold">{h.type === "legal_hold" ? "Legal hold" : "Preservation request"} · by @{h.placedBy} · {fmt(h.placedAt)}</p>
            <p className="text-muted-foreground">{h.reason}</p>
            {h.releasedAt ? <p className="text-muted-foreground">Released by @{h.releasedBy} {fmt(h.releasedAt)}: {h.releaseNote}</p>
              : canDecide && <button onClick={() => go({ type: "release_hold", holdId: h.id, text }, "Hold released")} className="mt-1 rounded bg-muted px-2 py-1 text-[11px] font-semibold">Release (uses the note below)</button>}
          </div>
        ))}
        {d.requests.map((r) => (
          <div key={r.id} className="mt-2 rounded-lg border border-border/60 p-2">
            <p className="font-semibold">Removal request · <span className={chip(r.status === "approved" || r.status === "executed" ? "verified" : r.status)}>{r.status.replace(/_/g, " ")}</span></p>
            <p className="text-muted-foreground">Requested by @{r.requestedBy} {fmt(r.requestedAt)} · {r.caseCount} case(s) reviewed</p><p>{r.justification}</p>
            <p className="mt-1 text-muted-foreground">1st approval: {r.firstApprover ? `@${r.firstApprover} ${fmt(r.firstAt)} — ${r.firstNote}` : "waiting"}</p>
            <p className="text-muted-foreground">2nd approval: {r.secondApprover ? `@${r.secondApprover} ${fmt(r.secondAt)} — ${r.secondNote}` : "waiting"}</p>
            {r.closingNote && <p className="text-muted-foreground">Closed: {r.closingNote}</p>}
            {canDecide && r.status === "pending" && (r.mine ? <p className="mt-1 text-[11px] text-amber-400">You requested or already approved this, so a different owner/admin must act next.</p>
              : <button onClick={() => go({ type: "approve_deletion", requestId: r.id, text }, "Approval recorded")} className="mt-1 rounded bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground">Approve (uses the note below)</button>)}
            {canDecide && (r.status === "pending" || r.status === "approved") && <button onClick={() => go({ type: "reject_deletion", requestId: r.id, text }, "Request rejected")} className="ml-2 mt-1 rounded bg-muted px-2 py-1 text-[11px] font-semibold">Reject</button>}
          </div>
        ))}
        {canDecide ? (
          <div className="mt-3 border-t border-border/60 pt-2">
            <label className="text-[11px] font-semibold" htmlFor="ev-note">Written reason (required for every action)</label>
            <textarea id="ev-note" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} className="mt-1 w-full rounded-lg bg-input px-2 py-1.5 text-xs outline-hidden" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select aria-label="Hold type" value={holdType} onChange={(e) => setHoldType(e.target.value as typeof holdType)} className="rounded-lg bg-input px-2 py-1.5 text-xs"><option value="preservation_request">Preservation request</option><option value="legal_hold">Legal hold</option></select>
              <button onClick={() => go({ type: "place_hold", orderId, holdType, text }, "Hold placed")} className="rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold">Place hold</button>
              <button disabled={!video || !d.cases.length || openCase} onClick={() => go({ type: "request_deletion", orderId, text }, "Removal requested")} className="rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50">Request video removal</button>
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">Removal needs the requester plus two other owners/admins. Only the video file is removed; photos, receipts and order records are always kept.</p>
          </div>
        ) : <p className="mt-2 text-[11px] text-muted-foreground">Holds and removal decisions are made by owners and admins.</p>}
      </Box>
      <Box title="Audit trail">
        <ul className="max-h-64 space-y-1 overflow-y-auto font-mono text-[10px]">{d.audit.map((a, i) => <li key={i}>{fmt(a.at)} · {a.actor ? `@${a.actor}` : "system"} · {a.action} · <span className="text-muted-foreground">{a.details}</span></li>)}</ul>
      </Box>
    </div>
  );
}
