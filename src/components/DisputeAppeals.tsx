import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

/**
 * A party's own view of the decision on a dispute and their three appeals. Everything is decided by the dispute
 * steps in the database (who may appeal, the order of appeals, the limit of three); this only shows and asks.
 */
const OUTCOME: Record<string, string> = {
  buyer_favored: "Decided for the buyer", seller_favored: "Decided for the seller", split: "Split between both sides",
  dismissed: "Dismissed", no_fault_refund: "Refund with no fault found",
  upheld: "Earlier decision kept", overturned: "Earlier decision reversed", modified: "Earlier decision changed",
  remanded_for_investigation: "Sent back for a new investigation",
};
const APPEAL_STATE: Record<string, string> = { submitted: "Waiting for a reviewer", assigned: "With a reviewer", under_review: "With a reviewer", decided: "Decided", dismissed: "Dismissed" };
const money = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;
type Decision = { outcome: string; summary: string | null; awarded_amount_cents: number | null; requires_return: boolean | null; decided_at: string };
type Appeal = { id: string; party_appeal_number: number | null; appeal_level: number; status: string; created_at: string; decision?: { outcome: string; findings: string; refund_amount_cents: number; decided_at: string } };

export function DisputeAppeals({ disputeId, closed }: { disputeId: string; closed: boolean }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [waived, setWaived] = useState(false);
  const [mode, setMode] = useState<"" | "appeal" | "accept">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState<{ seller_response_due_at: string; seller_responded_at: string | null; evidence_due_at: string | null } | null>(null);
  useTxLanguage();
  const db = supabase as any;

  const load = useCallback(async () => {
    const [{ data: d }, { data: a }, { data: w }] = await Promise.all([
      db.from("dispute_initial_decisions").select("outcome,summary,awarded_amount_cents,requires_return,decided_at").eq("dispute_id", disputeId).maybeSingle(),
      db.from("dispute_appeals").select("id,party_appeal_number,appeal_level,status,created_at").eq("dispute_id", disputeId).order("created_at"),
      db.from("dispute_appeal_waivers").select("id").eq("dispute_id", disputeId).limit(1),
    ]);
    const rows = (a ?? []) as Appeal[];
    if (rows.length) {
      const { data: dec } = await db.from("dispute_appeal_decisions").select("appeal_id,outcome,findings,refund_amount_cents,decided_at").in("appeal_id", rows.map((r) => r.id));
      for (const r of rows) r.decision = (dec ?? []).find((x: any) => x.appeal_id === r.id);
    }
    const { data: pw } = await db.from("dispute_response_windows").select("seller_response_due_at,seller_responded_at,evidence_due_at").eq("dispute_id", disputeId).maybeSingle();
    setWin(pw ?? null);
    setDecision(d ?? null); setAppeals(rows); setWaived(!!w?.length);
  }, [db, disputeId]);
  useEffect(() => { void load(); }, [load]);

  if (!decision) {
    // Before the first decision: the 48-hour response and evidence periods, with real dates.
    if (!win || closed) return null;
    const closes = new Date(win.evidence_due_at ?? new Date(win.seller_response_due_at).getTime() + 48 * 3_600_000);
    const sellerOpen = !win.seller_responded_at && new Date(win.seller_response_due_at) > new Date();
    return (
      <section aria-label={tx("Dispute periods")} data-testid="dispute-periods" className="mt-2 space-y-1 rounded-lg border border-border p-3 text-xs">
        {win.seller_responded_at
          ? <p>{tx("Seller responded")}: {new Date(win.seller_responded_at).toLocaleString()}</p>
          : <p>{tx("Seller response due")}: {new Date(win.seller_response_due_at).toLocaleString()}</p>}
        {closes > new Date()
          ? !sellerOpen && <p className="font-semibold">{tx("Both sides can add evidence until")}: {closes.toLocaleString()}</p>
          : <p className="font-semibold">{tx("The evidence period has ended. The case is with a reviewer.")}</p>}
      </section>
    );
  }
  const used = appeals.length;
  const pending = appeals.some((a) => a.status !== "decided" && a.status !== "dismissed");
  const canAct = !closed && !waived && !pending && used < 3;

  async function send() {
    setBusy(true);
    const { error } = mode === "appeal"
      ? await db.rpc("submit_dispute_appeal", { p_dispute_id: disputeId, p_reason: text.trim(), p_evidence_keys: [] })
      : await db.rpc("submit_appeal_waiver", { p_dispute_id: disputeId, p_statement: text.trim() });
    setBusy(false);
    if (error) return toast.error(memberErrorText(error));
    toast.success(tx(mode === "appeal" ? "Appeal sent" : "Decision accepted"));
    setMode(""); setText(""); void load();
  }
  const min = mode === "appeal" ? 30 : 15;

  return (
    <section aria-label={tx("Decision and appeals")} className="mt-2 space-y-2 rounded-lg border border-border p-3 text-xs">
      <div>
        <p className="font-bold">{tx("Decision")}: {tx(OUTCOME[decision.outcome] ?? decision.outcome)}</p>
        {decision.summary && <p className="mt-1 text-muted-foreground">{decision.summary}</p>}
        <p className="mt-1 text-[11px] text-muted-foreground">{decision.awarded_amount_cents ? `${tx("Amount returned to the buyer")}: ${money(decision.awarded_amount_cents)} · ` : ""}{new Date(decision.decided_at).toLocaleString()}</p>
      </div>
      {appeals.map((a, i) => (
        <div key={a.id} className="rounded-md bg-muted/40 p-2">
          <p className="font-semibold">{tx("Your appeal {{number}} of 3", { number: a.party_appeal_number ?? i + 1 })} · {tx(APPEAL_STATE[a.status] ?? a.status)}</p>
          {a.decision && <p className="mt-1 text-muted-foreground">{tx(OUTCOME[a.decision.outcome] ?? a.decision.outcome)}. {a.decision.findings}{a.decision.refund_amount_cents ? ` ${tx("Refund")}: ${money(a.decision.refund_amount_cents)}.` : ""}</p>}
        </div>
      ))}
      {waived && <p className="font-semibold">{tx("You accepted the decision and gave up your remaining appeals.")}</p>}
      {!waived && used >= 3 && !pending && <p className="font-semibold">{tx("You have used all three appeals. The third decision is final.")}</p>}
      {pending && <p className="text-muted-foreground">{tx("Your appeal is being reviewed by someone who did not make the earlier decision.")}</p>}
      {canAct && mode === "" && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setMode("appeal")} className="min-h-11 rounded-lg bg-primary px-3 font-bold text-primary-foreground">{tx("Appeal this decision ({{used}} of 3 used)", { used })}</button>
          <button onClick={() => setMode("accept")} className="min-h-11 rounded-lg border border-border px-3 font-bold">{tx("Accept the decision")}</button>
        </div>
      )}
      {canAct && mode !== "" && (
        <div className="space-y-2">
          <label className="block font-semibold" htmlFor={`appeal-${disputeId}`}>{tx(mode === "appeal" ? "Why is the decision wrong? (30 characters or more)" : "Confirm in your own words that you accept the decision and give up your remaining appeals (15 characters or more)")}</label>
          <textarea id={`appeal-${disputeId}`} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000} className="w-full rounded-lg bg-input px-3 py-2 outline-none" />
          {mode === "appeal" && <p className="text-[11px] text-muted-foreground">{tx("Each appeal is reviewed by a different person than before. The third appeal is decided by the Owner and is final.")}</p>}
          <div className="flex gap-2">
            <button disabled={busy || text.trim().length < min} onClick={() => void send()} className="min-h-11 rounded-lg bg-primary px-3 font-bold text-primary-foreground disabled:opacity-50">{tx(mode === "appeal" ? "Send appeal" : "Accept and give up appeals")}</button>
            <button onClick={() => { setMode(""); setText(""); }} className="min-h-11 rounded-lg border border-border px-3 font-bold">{tx("Cancel")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
