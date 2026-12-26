import { PagedRecords } from '@/components/admin/ManagementKit';
import { useCallback, useEffect, useState } from "react";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/**
 * Staff queue for dispute appeals. The database decides who may review what (never the person who made an earlier
 * decision on the same dispute, never a party, the Owner only for the third appeal); this screen only asks.
 */
const OUTCOMES = [["upheld", "Keep the earlier decision"], ["overturned", "Reverse the earlier decision"], ["modified", "Change the earlier decision"], ["remanded_for_investigation", "Send back for a new investigation"], ["dismissed", "Dismiss the appeal"]] as const;
type Row = { id: string; dispute_id: string; party: string; appeal_level: number; status: string; assigned_reviewer_id: string | null; reason: string | null; submission_reason: string | null; created_at: string };
type Staff = { user_id: string; role: string; username: string };

export function AdminAppealsQueue() {
  const { user } = useAuth();
  const db = supabase as any;
  const [rows, setRows] = useState<Row[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Record<string, { outcome: string; findings: string; refund: string }>>({});
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const [{ data: a }, { data: r }] = await Promise.all([
      db.from("dispute_appeals").select("id,dispute_id,party,appeal_level,status,assigned_reviewer_id,reason,submission_reason,created_at").in("status", ["submitted", "assigned", "under_review"]).order("created_at"),
      db.from("user_roles").select("user_id,role").in("role", ["admin", "owner"]),
    ]);
    const ids = [...new Set(((r ?? []) as Staff[]).map((x) => x.user_id))];
    const { data: p } = ids.length ? await db.from("profiles").select("id,username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", ids) : { data: [] };
    setRows((a ?? []) as Row[]);
    setStaff(((r ?? []) as Staff[]).map((x) => ({ ...x, username: (p ?? []).find((y: any) => y.id === x.user_id)?.username ?? x.user_id.slice(0, 8) })));
  }, [db]);
  useEffect(() => { void load(); }, [load]);

  async function assign(a: Row) {
    const reviewer = pick[a.id]; if (!reviewer) return;
    setBusy(a.id);
    const { error } = await db.rpc("assign_appeal_reviewer", { p_appeal_id: a.id, p_reviewer_id: reviewer, p_assignment_reason: `Reviewer for appeal ${a.appeal_level}` });
    setBusy("");
    if (error) return toast.error(error.message);
    toast.success("Reviewer assigned"); void load();
  }
  async function decide(a: Row) {
    const f = form[a.id]; if (!f) return;
    const cents = Math.round(Number(f.refund || 0) * 100);
    if (!Number.isFinite(cents) || cents < 0) return toast.error("Enter the refund in dollars, or leave it empty.");
    setBusy(a.id);
    const { error } = await db.rpc("record_appeal_decision", { p_appeal_id: a.id, p_outcome: f.outcome, p_findings: f.findings.trim(), p_corrective_actions: null, p_refund_amount_cents: cents, p_return_required: false });
    setBusy("");
    if (error) return toast.error(error.message);
    toast.success("Appeal decided"); void load();
  }

  return (
    <section aria-label="Dispute appeals" className="pb-panel space-y-3 p-4">
      <div>
        <h2 className="text-sm font-black">Dispute appeals</h2>
        <p className="text-xs text-muted-foreground">Appeals 1 and 2 go to two different administrators who made no earlier decision on the dispute. Appeal 3 is decided by the Owner and is final. A decision here records the outcome; any refund is then issued from the order.</p>
      </div>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">No appeals are waiting.</p>}
      <PagedRecords rows={rows} as="div" label="appeals">{(page) => page.map((a) => {
        const mine = a.assigned_reviewer_id === user?.id;
        const choices = staff.filter((s) => (a.appeal_level === 3 ? s.role === "owner" : s.role === "admin"));
        const f = form[a.id] ?? { outcome: "upheld", findings: "", refund: "" };
        return (
          <div key={a.id} className="space-y-2 rounded-lg border border-border p-3 text-xs">
            <p className="font-bold">Appeal {a.appeal_level} of 3 by the {a.party} · dispute {a.dispute_id.slice(0, 8)} · {new Date(a.created_at).toLocaleString()}</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{a.reason ?? a.submission_reason}</p>
            {!a.assigned_reviewer_id && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="font-semibold" htmlFor={`rev-${a.id}`}>Reviewer</label>
                <select id={`rev-${a.id}`} value={pick[a.id] ?? ""} onChange={(e) => setPick({ ...pick, [a.id]: e.target.value })} className="min-h-11 rounded-lg bg-input px-3">
                  <option value="">Choose…</option>
                  {choices.map((s) => <option key={s.user_id} value={s.user_id}>@{s.username}{s.role === "owner" ? " (Owner)" : ""}</option>)}
                </select>
                <button disabled={busy === a.id || !pick[a.id]} onClick={() => void assign(a)} className="min-h-11 rounded-lg bg-primary px-3 font-bold text-primary-foreground disabled:opacity-50">Assign</button>
              </div>
            )}
            {a.assigned_reviewer_id && !mine && <p className="font-semibold">With @{staff.find((s) => s.user_id === a.assigned_reviewer_id)?.username ?? "another reviewer"}.</p>}
            {mine && (
              <div className="space-y-2">
                <label className="block font-semibold" htmlFor={`out-${a.id}`}>Your decision</label>
                <select id={`out-${a.id}`} value={f.outcome} onChange={(e) => setForm({ ...form, [a.id]: { ...f, outcome: e.target.value } })} className="min-h-11 w-full rounded-lg bg-input px-3">
                  {OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label className="block font-semibold" htmlFor={`find-${a.id}`}>Findings shown to the person who appealed (30 characters or more)</label>
                <textarea id={`find-${a.id}`} rows={3} value={f.findings} onChange={(e) => setForm({ ...form, [a.id]: { ...f, findings: e.target.value } })} className="w-full rounded-lg bg-input px-3 py-2 outline-none" />
                <label className="block font-semibold" htmlFor={`ref-${a.id}`}>Refund decided, in dollars (optional)</label>
                <input id={`ref-${a.id}`} inputMode="decimal" value={f.refund} onChange={(e) => setForm({ ...form, [a.id]: { ...f, refund: e.target.value } })} className="min-h-11 w-40 rounded-lg bg-input px-3 outline-none" />
                <div><button disabled={busy === a.id || f.findings.trim().length < 30} onClick={() => void decide(a)} className="min-h-11 rounded-lg bg-primary px-3 font-bold text-primary-foreground disabled:opacity-50">Record decision</button></div>
              </div>
            )}
          </div>
        );
      })}</PagedRecords>
    </section>
  );
}
