import type { ReactNode } from "react";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { founderMoney, FOUNDER_STATUS_LABEL, FOUNDER_TIER_LABEL, type FounderStatus, type FounderTier } from "@/lib/foundingMember";
import type { FounderReport } from "@/lib/founderProgram.server";

export const money = founderMoney;
export const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const dateOnly = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
export const statusLabel = (s: string) => FOUNDER_STATUS_LABEL[s as FounderStatus] ?? s;
export const tierLabel = (t: string) => FOUNDER_TIER_LABEL[t as FounderTier] ?? t;
export const REASON_LABEL: Record<string, string> = { founder_ineligible: "Founder not eligible", referral_expired: "Referral expired", over_cap: "Over the monthly limit" };
export const SIDE_STATE_LABEL: Record<string, string> = { none: "Not referred", eligible: "Earned", expired_referral: "Referral expired", founder_ineligible: "Founder not eligible", same_founder: "Same founder (counted once)", excluded_void: "Voided referral", excluded_related: "Related account", other: "Another founder" };

const STATUS_CLS: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300", grace: "bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300",
  suspended: "bg-orange-500/15 text-orange-700 ring-orange-500/40 dark:text-orange-300", final_warning: "bg-red-500/15 text-red-700 ring-red-500/40 dark:text-red-300",
  terminated: "bg-muted text-muted-foreground ring-border", fraud_hold: "bg-violet-500/15 text-violet-700 ring-violet-500/40 dark:text-violet-300",
};
export function StatusPill({ status }: { status: string }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ring-1 ${STATUS_CLS[status] ?? STATUS_CLS["terminated"]}`}>{statusLabel(status)}</span>;
}
const TIER_CLS: Record<string, string> = { diamond: "bg-cyan-500/15 text-cyan-700 ring-cyan-500/40 dark:text-cyan-200", gold: "bg-amber-500/15 text-amber-700 ring-amber-500/50 dark:text-amber-300", silver: "bg-slate-400/20 text-slate-700 ring-slate-400/50 dark:text-slate-200" };
export function TierPill({ tier, number }: { tier: string; number?: number }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ring-1 ${TIER_CLS[tier] ?? TIER_CLS["silver"]}`}>{tierLabel(tier)}{number ? ` #${number}` : ""}</span>;
}
export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-black tabular-nums ${tone === "bad" ? "text-destructive" : tone === "warn" ? "text-amber-600 dark:text-amber-300" : tone === "good" ? "text-emerald-600 dark:text-emerald-300" : ""}`}>{value}</p>
      {note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
export function Section({ title, about, children, actions }: { title: string; about?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="text-base font-black">{title}</h2>{about ? <p className="text-sm text-muted-foreground">{about}</p> : null}</div>
        {actions}
      </div>
      {children}
    </section>
  );
}
export function Empty({ children }: { children: ReactNode }) { return <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">{children}</p>; }
/** A plain data table that scrolls sideways inside its own box on narrow screens. */
export function DataTable({ head, rows, empty, label }: { head: string[]; rows: ReactNode[][]; empty: string; label: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="max-w-full overflow-x-auto rounded-lg border border-border" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full min-w-max text-left text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground"><tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border align-top">{r.map((c, j) => <td key={j} className="whitespace-nowrap px-3 py-2 tabular-nums">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm">
      <Button size="sm" variant="outline" disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="tabular-nums text-muted-foreground">Page {page + 1} of {pages}</span>
      <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  );
}
/** Three real downloads. Each one first saves the exact data and its fingerprint on the server, then builds the file from it. */
export function ExportButtons({ label, make }: { label: string; make: (format: "pdf" | "xlsx" | "csv") => Promise<FounderReport> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (format: "pdf" | "xlsx" | "csv") => {
    setBusy(format);
    try {
      const report = await make(format);
      const { downloadFounderReport } = await import("@/lib/founderReports");
      await downloadFounderReport(report);
      toast.success(`Report FR-${String(report.number).padStart(6, "0")} downloaded`, { description: "Saved in Reports with its fingerprint." });
    } catch (e) { toast.error(e instanceof Error ? e.message : "The report could not be created."); }
    setBusy(null);
  };
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {(["pdf", "xlsx", "csv"] as const).map((f) => (
        <Button key={f} size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(f)}>
          {busy === f ? <Loader2 className="animate-spin" /> : <Download />}{f === "pdf" ? "PDF" : f === "xlsx" ? "Excel" : "CSV"}
        </Button>
      ))}
    </div>
  );
}
export function GateMessage({ error }: { error: unknown }) {
  const text = error instanceof Error ? error.message : "This could not be loaded.";
  return <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm"><p className="font-bold">{text}</p>{text.includes("staff authorization code") ? <p className="mt-1 text-muted-foreground">Your personal code is entered in the Owner Portal. <a href="/admin" className="font-semibold text-primary underline">Open the Owner Portal</a>, enter your code, then come back to this page.</p> : null}</div>;
}
