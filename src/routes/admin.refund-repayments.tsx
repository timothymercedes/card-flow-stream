import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FinancialAdminGate } from "@/components/admin/FinancialAdminGate";
import { RefundRepaymentCard, type RepaymentEntry } from "@/components/admin/RefundRepaymentCard";
import { confirmRepayment, getRepaymentQueue, recordRepayment } from "@/lib/refundRepaymentStaff.functions";
import { manualRepaymentConfirmProblem } from "@/lib/refundManualRepayment";
import type { RepaymentCase } from "@/lib/refundRepaymentStaff";

export const Route = createFileRoute("/admin/refund-repayments")({
  head: () => ({ meta: [
    { title: "Refund repayments — PullBid Live Admin" }, { name: "description", content: "Record and confirm repayments to buyers whose card refund failed." },
    { property: "og:title", content: "Refund repayments — PullBid Live Admin" }, { property: "og:description", content: "Staff-only repayment records." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex,nofollow" },
  ] }),
  component: () => <FinancialAdminGate><Page /></FinancialAdminGate>,
});

// Stand-in people and cases for the example view. Nothing here is read from or saved to the database.
const STAFF_A = "00000000-0000-4000-8000-0000000000a1", STAFF_B = "00000000-0000-4000-8000-0000000000b2";
const NAMES: Record<string, string> = { [STAFF_A]: "Staff member A", [STAFF_B]: "Staff member B" };
const EXAMPLES: RepaymentCase[] = [
  { caseKey: "example-case-0001", environment: "sandbox", orderId: "3f9c21aa-0000-4000-8000-000000000001", owedCents: 5000, failedAt: "2026-12-04T22:41:00Z",
    history: [{ at: "2026-12-04T22:41:00Z", text: "Stripe reported that the card refund failed" }, { at: "2026-12-04T22:41:00Z", text: "Marked: must be refunded another way" }], repayment: null },
  { caseKey: "example-case-0002", environment: "sandbox", orderId: "8b17e4d2-0000-4000-8000-000000000002", owedCents: 12849, failedAt: "2026-12-03T15:05:00Z",
    history: [{ at: "2026-12-03T15:05:00Z", text: "Stripe reported that the card refund failed" }, { at: "2026-12-04T10:12:00Z", text: "Repayment recorded" }],
    repayment: { amountCents: 12849, method: "bank_transfer", reference: "WIRE-20261204-7731", sentOn: "2026-12-04", note: null, recordedBy: STAFF_A, recordedByName: NAMES[STAFF_A]!, recordedAt: "2026-12-04T10:12:00Z", confirmedBy: null, confirmedByName: null, confirmedAt: null } },
];

function Page() {
  const qc = useQueryClient();
  const load = useServerFn(getRepaymentQueue), record = useServerFn(recordRepayment), confirm = useServerFn(confirmRepayment);
  const q = useQuery({ queryKey: ["refund-repayments"], retry: false, queryFn: () => load() });
  const done = (r: { ok: boolean; problems?: string[] }) => { if (r.ok) void qc.invalidateQueries({ queryKey: ["refund-repayments"] }); return r.ok ? [] : r.problems ?? ["This could not be completed."]; };
  const fail = () => ["This could not be completed. Nothing was recorded."];
  const recordM = useMutation({ mutationFn: (e: RepaymentEntry) => record({ data: e }) });
  const confirmM = useMutation({ mutationFn: (caseKey: string) => confirm({ data: { caseKey } }) });

  const [example, setExample] = useState(false);
  const [viewer, setViewer] = useState(STAFF_A);
  const [cases, setCases] = useState(EXAMPLES);
  const patch = (key: string, next: (c: RepaymentCase) => RepaymentCase) => setCases((all) => all.map((c) => (c.caseKey === key ? next(c) : c)));
  const exampleRecord = async (e: RepaymentEntry) => {
    const now = new Date().toISOString();
    patch(e.caseKey, (c) => c.repayment ? c : { ...c, history: [...c.history, { at: now, text: "Repayment recorded" }],
      repayment: { amountCents: e.amountCents, method: e.method, reference: e.reference, sentOn: e.sentOn, note: e.note ?? null, recordedBy: viewer, recordedByName: NAMES[viewer]!, recordedAt: now, confirmedBy: null, confirmedByName: null, confirmedAt: null } });
    return [];
  };
  const exampleConfirm = async (key: string) => {
    const r = cases.find((c) => c.caseKey === key)?.repayment;
    if (!r) return ["No repayment is recorded yet"];
    const problem = manualRepaymentConfirmProblem({ recordedBy: r.recordedBy, confirmedBy: r.confirmedBy, staffId: viewer });
    if (problem) return [problem === "already_confirmed" ? "This repayment was already confirmed." : problem];
    const now = new Date().toISOString();
    patch(key, (c) => ({ ...c, history: [...c.history, { at: now, text: "Repayment confirmed by a second staff member" }], repayment: { ...c.repayment!, confirmedBy: viewer, confirmedByName: NAMES[viewer]!, confirmedAt: now } }));
    return [];
  };

  const d = q.data;
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Refund repayments</h1>
            <p className="text-sm text-muted-foreground">For buyers whose card refund failed for good. One staff member records the repayment; a different one confirms it.</p>
          </div>
          <Link to="/admin" className="shrink-0 text-xs text-muted-foreground underline">Back to admin</Link>
        </div>

        {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {q.isError && <p role="alert" className="text-sm text-destructive">This screen is for the owner and administrators, or the records could not be read.</p>}

        {d && !d.active && (
          <Card className="border-dashed p-4">
            <h2 className="font-semibold">Not switched on</h2>
            <p className="mt-1 text-sm text-muted-foreground">{(d.notice ?? "").replace(/^Not switched on\.\s*/, "")}</p>
            <Button className="mt-3" variant="outline" onClick={() => setExample((x) => !x)}>{example ? "Hide example" : "Show example"}</Button>
          </Card>
        )}

        {d && !d.active && example && (
          <section aria-label="Example" className="space-y-4">
            <Card className="p-4">
              <p className="text-sm font-semibold">Example only — made-up cases, nothing is saved or sent</p>
              <label className="mt-2 block text-sm">Viewing as{" "}
                <select aria-label="Viewing as" className="ml-2 h-9 rounded-md border border-input bg-background px-2" value={viewer} onChange={(e) => setViewer(e.target.value)}>
                  <option value={STAFF_A}>{NAMES[STAFF_A]}</option><option value={STAFF_B}>{NAMES[STAFF_B]}</option></select></label>
            </Card>
            {cases.map((c) => <RefundRepaymentCard key={c.caseKey} c={c} viewerId={viewer} onRecord={exampleRecord} onConfirm={exampleConfirm} />)}
          </section>
        )}

        {d?.active && (d.cases.length === 0
          ? <Card className="p-4 text-sm">No buyer is waiting to be repaid another way.</Card>
          : <PagedRecords rows={d.cases} as="div" label="cases">{(page) => page.map((c) => <RefundRepaymentCard key={c.caseKey} c={c} viewerId={d.viewerId}
              onRecord={(e) => recordM.mutateAsync(e).then(done, fail)} onConfirm={(k) => confirmM.mutateAsync(k).then(done, fail)} />)}</PagedRecords>)}

        <Card className="p-4 text-sm">
          <h2 className="font-semibold">Before repaying a buyer</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Re-check the case first. If the card refund now shows as refunded or in progress, stop.</li>
            <li>Send exactly the amount shown. Never repay from a seller's balance, a reserve or disputed funds.</li>
            <li>Never mark the order refunded by hand. The repayment record is the proof.</li>
          </ul>
        </Card>
      </div>
    </AppShell>
  );
}
