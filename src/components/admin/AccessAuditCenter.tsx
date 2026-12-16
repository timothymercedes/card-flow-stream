import { Fragment, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exportAccessAudit, readAccessActions, readAccessAudit } from "@/lib/accessAudit.functions";
import { ACCESS_AUDIT_COLUMNS, accessAuditCells, accessAuditCsv, accessDurationSeconds, accessExpiresAt, accessStatusText, categoryLabel, durationText, type AccessAuditRow } from "@/lib/accessAudit";
import { easternStamp } from "@/lib/contentArchiveAdmin";
import { accessDeniedText } from "@/lib/staffAccess";

const select = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm";
type Filters = { q: string; role: string; category: string; status: string; from: string; to: string };
const NONE: Filters = { q: "", role: "", category: "", status: "", from: "", to: "" };
const clean = (f: Filters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, v.trim()])) as Record<string, string>;

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Owner only (checked on the server with the personal staff code): who opened restricted information, why, when, and what happened. */
export function AccessAuditCenter() {
  const read = useServerFn(readAccessAudit), exportAll = useServerFn(exportAccessAudit), readActions = useServerFn(readAccessActions);
  const [draft, setDraft] = useState<Filters>(NONE), [filters, setFilters] = useState<Filters>(NONE), [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["access-audit", filters, page], queryFn: () => read({ data: { ...clean(filters), page } as never }), placeholderData: keepPreviousData, retry: false });
  const actions = useQuery({ queryKey: ["access-audit-actions", open], queryFn: () => readActions({ data: { id: open! } }), enabled: !!open, retry: false });
  const now = q.data ? Date.parse(q.data.asOf) : 0;

  async function download(format: "pdf" | "csv") {
    setBusy(format);
    try {
      const r = await exportAll({ data: { ...clean(filters), format } as never });
      const at = Date.parse(r.generatedAt), stamp = r.generatedAt.slice(0, 19).replace(/[:T]/g, "-");
      if (format === "csv") save(`access-audit-${stamp}.csv`, new Blob(["\ufeff", accessAuditCsv(r.rows, at)], { type: "text/csv;charset=utf-8" }));
      else {
        const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
        const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
        doc.setFontSize(14); doc.text("PullBid Live — Access Audit Report", 40, 40);
        doc.setFontSize(9);
        doc.text(`Generated ${easternStamp(r.generatedAt)} (server time ${r.generatedAt}) · ${r.rows.length} record${r.rows.length === 1 ? "" : "s"}${r.capped ? " · list limit reached, narrow the dates" : ""}`, 40, 56);
        doc.text(`Filters: ${Object.entries(r.filters).map(([k, v]) => `${k} = ${v}`).join("; ") || "none"} · Confidential: Owner only`, 40, 68);
        autoTable(doc, { startY: 80, head: [[...ACCESS_AUDIT_COLUMNS]], body: r.rows.map((row) => accessAuditCells(row, at)), styles: { fontSize: 6, cellPadding: 2, overflow: "linebreak" }, headStyles: { fillColor: [20, 20, 20] }, columnStyles: { 8: { cellWidth: 130 }, 13: { cellWidth: 60 } }, margin: { left: 24, right: 24 } });
        save(`access-audit-${stamp}.pdf`, doc.output("blob"));
      }
      toast.success(`${format.toUpperCase()} report downloaded`, { description: `${r.rows.length} records. The export was recorded.` });
    } catch (e) { toast.error(e instanceof Error ? e.message : "The report could not be created."); }
    setBusy(null);
  }

  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <section className="space-y-4" data-testid="access-audit-center">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-primary" aria-hidden />Access Audit Center</h2>
        <p className="text-sm text-muted-foreground">Only you can open this. Every request by staff, you included, to open restricted information: private profiles, the Content Archive, message reviews and member activity history. Granted and refused requests are both kept, and nobody can change or delete them.</p>
      </div>
      <form className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-3 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_auto]" role="search" aria-label="Search access records"
        onSubmit={(e) => { e.preventDefault(); setPage(0); setOpen(null); setFilters(draft); }}>
        <label className="col-span-2 text-xs font-bold lg:col-span-1">Staff, member, record or reference<Input className="mt-1" value={draft.q} maxLength={120} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="@username, reason words or a record ID" /></label>
        <label className="text-xs font-bold">Role<select className={`${select} mt-1 w-full`} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}><option value="">All roles</option><option value="owner">Owner</option><option value="admin">Admin</option><option value="moderator">Moderator</option><option value="support">Support</option></select></label>
        <label className="text-xs font-bold">Category<select className={`${select} mt-1 w-full`} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}><option value="">All categories</option>{(["private_profile", "content_archive", "message_review", "confidential_record", "investigation"] as const).map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}</select></label>
        <label className="text-xs font-bold">Result<select className={`${select} mt-1 w-full`} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}><option value="">Granted and denied</option><option value="granted">Granted</option><option value="denied">Denied</option><option value="open">Open right now</option></select></label>
        <label className="text-xs font-bold">From (ET)<Input className="mt-1" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
        <label className="text-xs font-bold">To (ET)<Input className="mt-1" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-1"><Button type="submit" className="min-h-10">Search</Button><Button type="button" variant="outline" className="min-h-10" onClick={() => { setDraft(NONE); setFilters(NONE); setPage(0); }}>Clear</Button></div>
      </form>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="min-w-0 text-sm text-muted-foreground" role="status">{q.isPending ? "Loading access records…" : q.isError ? "" : `${q.data.total.toLocaleString()} record${q.data.total === 1 ? "" : "s"} · ${q.data.granted.toLocaleString()} granted · ${q.data.denied.toLocaleString()} denied${q.data.capped ? " · the list limit was reached; narrow the dates to see older records" : ""}`}</p>
        <div className="flex shrink-0 gap-2" role="group" aria-label="Export access records">
          <Button type="button" variant="outline" size="sm" disabled={!!busy || !q.data} onClick={() => void download("pdf")}><Download className="h-4 w-4" aria-hidden />{busy === "pdf" ? "Creating…" : "PDF"}</Button>
          <Button type="button" variant="outline" size="sm" disabled={!!busy || !q.data} onClick={() => void download("csv")}><Download className="h-4 w-4" aria-hidden />{busy === "csv" ? "Creating…" : "CSV"}</Button>
        </div>
      </div>
      {q.isError && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{q.error instanceof Error ? q.error.message : "The access records could not be read."}</p>}
      {q.data && q.data.total === 0 && <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">No access records match.</p>}
      {q.data && q.data.rows.length > 0 && (
        <div className="max-w-full overflow-x-auto rounded-lg border border-border" role="region" aria-label="Access records" tabIndex={0}>
          <table className="w-full min-w-[60rem] text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground"><tr><th className="p-2">When (Eastern)</th><th className="p-2">Staff</th><th className="p-2">Opened</th><th className="p-2">Reason</th><th className="p-2">Result</th><th className="p-2">Ends / duration</th><th className="p-2"><span className="sr-only">Details</span></th></tr></thead>
            <tbody>
              {q.data.rows.map((r: AccessAuditRow) => {
                const end = r.endedAt ?? accessExpiresAt(r);
                return (
                  <Fragment key={`${r.source}:${r.id}`}>
                    <tr className="border-t border-border align-top">
                      <td className="p-2 whitespace-nowrap"><span title={`Server time ${r.at}`}>{easternStamp(r.at)}</span></td>
                      <td className="p-2"><strong>{r.staffUsername ? `@${r.staffUsername}` : "—"}</strong><span className="block text-xs text-muted-foreground">{r.staffRole} · {r.staffId.slice(0, 8)}</span></td>
                      <td className="p-2"><span className="font-medium">{categoryLabel(r.category)}</span><span className="block text-xs text-muted-foreground">{r.record}{r.targetUsername ? ` · @${r.targetUsername}` : ""}</span></td>
                      <td className="max-w-[22rem] p-2 whitespace-pre-wrap break-words">{r.reason}</td>
                      <td className="p-2"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${r.outcome === "denied" ? "bg-destructive/15 text-destructive" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"}`}>{accessStatusText(r, now)}</span>{r.denyReason && <span className="mt-1 block text-xs text-muted-foreground">{accessDeniedText(r.denyReason)}</span>}</td>
                      <td className="p-2 whitespace-nowrap text-xs">{end ? easternStamp(end) : "—"}<span className="block text-muted-foreground">{durationText(accessDurationSeconds(r, now))}</span></td>
                      <td className="p-2">{r.source === "session" && r.outcome === "granted" && <Button type="button" variant="outline" size="sm" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide" : "Activity"}</Button>}</td>
                    </tr>
                    {open === r.id && <tr className="border-t border-border bg-muted/40"><td colSpan={7} className="p-3 text-sm">
                      <p className="font-semibold">Recorded actions by @{r.staffUsername ?? "staff"} while this access was open</p>
                      <p className="text-xs text-muted-foreground">Record {r.id} · server time {r.at}. Actions come from the administration history; reading alone leaves no further line.</p>
                      {actions.isPending ? <p className="mt-2 text-muted-foreground">Loading…</p> : actions.isError ? <p role="alert" className="mt-2 text-destructive">The recorded actions could not be read.</p>
                        : actions.data.actions.length === 0 ? <p className="mt-2 text-muted-foreground">No recorded actions during this access.</p>
                        : <ul className="mt-2 space-y-1">{actions.data.actions.map((a) => <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2"><span className="whitespace-nowrap text-xs text-muted-foreground">{easternStamp(a.at)}</span><span className="min-w-0 break-words">{a.action.replace(/[._]/g, " ")}{a.about ? ` (${a.about})` : ""}{a.reason ? ` — ${a.reason}` : ""}</span></li>)}</ul>}
                    </td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {q.data && pages > 1 && <nav className="flex items-center justify-between gap-2" aria-label="Access record pages">
        <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
        <span className="text-sm text-muted-foreground">Page {page + 1} of {pages}</span>
        <Button type="button" variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
      </nav>}
    </section>
  );
}
