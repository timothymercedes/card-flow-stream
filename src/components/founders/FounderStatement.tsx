// The PullBid Founder Account as a bank-style statement, for the Owner only: balances, every entry with the balance after it,
// search, filters, an entry's full details and a PDF statement. It reads the ledger; it never moves money.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createFounderReportFn, getFounderStatementFn } from "@/lib/founderProgram.functions";
import { easternTime, signedMoney, STATEMENT_REASON_LABEL, STATEMENT_TYPE_LABEL } from "@/lib/founderStatement";
import { Empty, GateMessage, money, Pager, Section, Stat } from "./founderUi";

const blank = { q: "", reason: "", status: "", tier: "", from: null as string | null, to: null as string | null, founderId: null as string | null, minCents: null as number | null, maxCents: null as number | null, page: 0 };
type TypeFilter = "" | "contribution" | "reversal" | "cleared" | "withdrawal" | "correction";
const select = "h-9 max-w-full rounded-md border border-input bg-background px-2 text-sm";
const STATUS_CLS: Record<string, string> = { Pending: "bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300", Available: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300",
  Completed: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300", Reversed: "bg-red-500/15 text-red-700 ring-red-500/40 dark:text-red-300" };
const REASONS = ["founder_ineligible", "over_cap", "referral_expired_buyer", "referral_expired_seller"] as const;

export function FounderStatement() {
  const load = useServerFn(getFounderStatementFn), report = useServerFn(createFounderReportFn);
  const [draft, setDraft] = useState(""), [f, setF] = useState(blank), [type, setType] = useState<TypeFilter>(""), [openSeq, setOpenSeq] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["founder-statement", f, type], queryFn: () => load({ data: { filter: f, type } }), placeholderData: keepPreviousData, refetchInterval: 30_000 });
  if (q.isError) return <GateMessage error={q.error} />;
  const d = q.data;
  if (q.isLoading || !d) return <p className="py-6 text-center text-sm text-muted-foreground">Loading the statement…</p>;
  if (!d.installed) return null;
  const set = (patch: Partial<typeof blank>) => setF((x) => ({ ...x, ...patch, page: 0 }));
  const t = d.totals, detail = d.rows.find((r) => r.seq === openSeq) ?? null;
  const founderLine = (r: (typeof d.rows)[number]) => r.founderId ? `${r.founderName ?? (r.founderUsername ? `@${r.founderUsername}` : "Founder")}` : "PullBid Live";
  const pdf = async () => {
    setBusy(true);
    try {
      const made = await report({ data: { kind: d.filtered ? "filtered_search" : "full_account", format: "pdf", founderId: null, filter: { ...f, reason: f.reason.replace(/_(buyer|seller)$/, ""), page: 0 } } });
      const { downloadFounderReport } = await import("@/lib/founderReports");
      await downloadFounderReport(made);
      toast.success(`Statement FR-${String(made.number).padStart(6, "0")} downloaded`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "The statement could not be created."); }
    setBusy(false);
  };
  return (
    <Section title="Account statement" about={`Every credit and debit in order, with the balance after it. Times are Eastern Time. As of ${easternTime(d.asOf)}.`}
      actions={<Button size="sm" variant="outline" disabled={busy} onClick={() => void pdf()}>{busy ? <Loader2 className="animate-spin" /> : <Download />}{d.filtered ? "PDF statement of this search" : "PDF statement"}</Button>}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="founder-statement-totals">
        <Stat label="Total account balance" value={money(t.balanceCents)} tone="good" />
        <Stat label="Pending balance" value={money(t.pendingCents)} note="Still inside its hold period" />
        <Stat label="Available balance" value={money(t.availableCents)} note="Cleared and company-owned" />
        <Stat label="Contributions this month" value={money(t.monthContributedCents)} note="Net of reversals" />
        <Stat label="Lifetime contributions" value={money(t.lifetimeContributedCents)} note={`${money(t.lifetimeReversedCents)} reversed · ${money(t.withdrawnCents)} withdrawn`} />
      </div>
      <form className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto]" role="search" onSubmit={(e) => { e.preventDefault(); set({ q: draft }); }}>
        <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input className="pl-8" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} placeholder="Search Founder name, username, Founder number or transaction reference" aria-label="Search the statement" /></div>
        <div className="flex gap-2"><Button type="submit">Search</Button><Button type="button" variant="outline" onClick={() => { setDraft(""); setF(blank); setType(""); }}>Clear</Button></div>
      </form>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">From</span><Input type="date" className="h-9 w-40" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} /></label>
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">To</span><Input type="date" className="h-9 w-40" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} /></label>
        <label className="grid min-w-0 gap-1"><span className="text-xs text-muted-foreground">Founder</span><select className={select} value={f.founderId ?? ""} onChange={(e) => set({ founderId: e.target.value || null })}><option value="">All Founders</option>{d.founders.map((x) => <option key={x.id} value={x.id}>{x.number ? `#${x.number} ` : ""}{x.name ?? (x.username ? `@${x.username}` : "Founder")}</option>)}</select></label>
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">Reason</span><select className={select} value={f.reason} onChange={(e) => set({ reason: e.target.value })}><option value="">All reasons</option>{REASONS.map((k) => <option key={k} value={k}>{STATEMENT_REASON_LABEL[k]}</option>)}</select></label>
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">Transaction type</span><select className={select} value={type} onChange={(e) => { setType(e.target.value as TypeFilter); set({}); }}><option value="">All types</option>{Object.entries(STATEMENT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      {d.filtered ? <p className="text-sm text-muted-foreground" aria-live="polite">{d.count.toLocaleString()} matching {d.count === 1 ? "entry" : "entries"} · credits {money(d.creditsCents)} · debits {money(d.debitsCents)}. The balances above are for the whole account.</p> : null}
      {!d.complete ? <p className="text-xs text-amber-600 dark:text-amber-300">Showing the first 20,000 entries only.</p> : null}
      {d.rows.length === 0 ? <Empty>{d.filtered ? "Nothing matches this search." : "No transactions yet. An entry appears here only when a Founder share was not earned: an inactive Founder, an expired referral, or an amount over a commission limit."}</Empty> : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border" aria-label="Statement entries">
          {d.rows.map((r) => (
            <li key={r.seq}>
              <button type="button" onClick={() => setOpenSeq(r.seq)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-primary" aria-label={`Open ${r.reference}`}>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{founderLine(r)} <span className="font-normal text-muted-foreground">— {r.reasonLabel}</span></span>
                  <span className="block truncate text-xs text-muted-foreground">{r.founderUsername ? `@${r.founderUsername} · ` : ""}{r.founderNumber ? `Founder #${r.founderNumber} · ` : ""}{easternTime(r.at)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.reference}{r.orderNumber ? ` · Order ${r.orderNumber}` : ""}</span>
                </span>
                <span className="text-right">
                  <span className={`block text-sm font-black tabular-nums ${r.amountCents > 0 ? "text-emerald-600 dark:text-emerald-300" : r.amountCents < 0 ? "text-destructive" : "text-muted-foreground"}`}>{r.amountCents === 0 ? money(r.movedCents) : signedMoney(r.amountCents)}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground">Balance {money(r.balanceCents)}</span>
                  <span className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${STATUS_CLS[r.status] ?? "bg-muted text-muted-foreground ring-border"}`}>{r.status}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Pager page={d.page} pages={d.pages} onPage={(page) => setF((x) => ({ ...x, page }))} />
      <Dialog open={!!detail} onOpenChange={(v) => { if (!v) setOpenSeq(null); }}>
        <DialogContent className="max-w-xl">
          {detail ? <>
            <DialogHeader><DialogTitle>{detail.reference}</DialogTitle><DialogDescription>{detail.typeLabel} · {detail.reasonLabel}</DialogDescription></DialogHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {([["Amount", detail.amountCents === 0 ? `${money(detail.movedCents)} moved from pending to available` : signedMoney(detail.amountCents)], ["Date and time", easternTime(detail.at)], ["Status", detail.status],
                ["Balance after", money(detail.balanceCents)], ["Pending after", money(detail.pendingCents)], ["Available after", money(detail.availableCents)],
                ["Founder", detail.founderId ? `${detail.founderName ?? "Name not on file"}${detail.founderUsername ? ` (@${detail.founderUsername})` : ""}${detail.founderNumber ? ` · Founder #${detail.founderNumber}` : ""}` : "—"],
                ["Order", detail.orderNumber ?? detail.orderId ?? "—"], ["Sale paid", detail.paidAt ? easternTime(detail.paidAt) : "—"], ["Side of the sale", detail.side ? (detail.side === "buyer" ? "Referred buyer" : "Referred seller") : "—"],
                ["Seller / buyer", detail.orderId ? `${detail.seller ? `@${detail.seller}` : "—"} / ${detail.buyer ? `@${detail.buyer}` : "—"}` : "—"],
                ["Sale amount", detail.saleCents !== null ? money(detail.saleCents) : "—"], ["Commission at payment", detail.commissionAtPaymentCents !== null ? money(detail.commissionAtPaymentCents) : "—"],
                ["Final commission", detail.commissionCents !== null ? money(detail.commissionCents) : "—"], ["Founder share rate", detail.shareBps ? `${(detail.shareBps / 100).toFixed(2)}% of the commission` : "—"],
                ["Founder terms", detail.agreementVersion ? `Version ${detail.agreementVersion}` : "—"], ["Ledger note", detail.note || "—"], ["Transfer", detail.transferId ?? "—"], ["Provider reference", detail.providerRef ?? "—"], ["Ledger line", `#${detail.seq}`], ["Fingerprint", detail.hash || "—"],
              ] as [string, string][]).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words font-semibold tabular-nums">{v}</dd></div>)}
            </dl>
          </> : null}
        </DialogContent>
      </Dialog>
    </Section>
  );
}
