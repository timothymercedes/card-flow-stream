import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { callDatabaseStep, databaseStepMessage, isMissingDatabaseStep } from "@/lib/databaseStep";
import { REDRAW_DETAIL_MAX, REDRAW_REASONS, redrawRequestProblem } from "@/lib/giveawayRedraw";

type RequestRow = { id: string; status: string; replacement_winner_username: string | null };
type LooseTable = { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => PromiseLike<{ data: RequestRow[] | null; error: { code?: string } | null }> } } } } };

/**
 * Host side of a giveaway redraw: the host can only ask, with a listed reason and a written explanation.
 * The winner on screen does not change unless PullBid Live approves, and the host never picks the replacement.
 */
export function GiveawayRedrawRequest({ giveawayId }: { giveawayId: string }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [latest, setLatest] = useState<RequestRow | null>(null);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await (supabase as unknown as LooseTable)
      .from("giveaway_redraw_requests").select("id, status, replacement_winner_username")
      .eq("giveaway_id", giveawayId).order("created_at", { ascending: false }).limit(1);
    // The record table arrives with the security update; until then this control stays hidden.
    if (error) { setAvailable(false); return; }
    setAvailable(true);
    setLatest(data?.[0] ?? null);
  }
  useEffect(() => { setOpen(false); setLatest(null); setAvailable(null); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [giveawayId]);

  if (!available) return null;

  async function send() {
    const problem = redrawRequestProblem(code, detail);
    if (problem) return toast.error(problem);
    setBusy(true);
    const res = await callDatabaseStep<{ ok?: boolean }>("request_giveaway_redraw", { _giveaway_id: giveawayId, _reason_code: code, _reason_detail: detail.trim() });
    setBusy(false);
    if (res.error) {
      return toast.error(isMissingDatabaseStep(res.error) ? "Redraw requests are not available yet." : databaseStepMessage(res.error, "The request could not be sent."));
    }
    toast.success("Redraw request sent to PullBid Live");
    setOpen(false); setCode(""); setDetail("");
    void load();
  }

  async function withdraw() {
    if (!latest) return;
    setBusy(true);
    const res = await callDatabaseStep<{ ok?: boolean }>("withdraw_giveaway_redraw", { _request_id: latest.id });
    setBusy(false);
    if (res.error) return toast.error(databaseStepMessage(res.error, "The request could not be withdrawn."));
    toast.success("Request withdrawn");
    void load();
  }

  if (latest?.status === "pending") {
    return (
      <div className="mt-3 rounded-xl bg-black/30 p-3 text-left text-[11px] text-white/85">
        <p className="font-bold text-amber-300">Redraw request waiting for PullBid Live</p>
        <p className="mt-1">The winner shown stays the winner unless the request is approved.</p>
        <button onClick={withdraw} disabled={busy} className="mt-2 rounded-lg bg-white/15 px-3 py-1.5 font-bold text-white hover:bg-white/25 disabled:opacity-50">Withdraw request</button>
      </div>
    );
  }

  return (
    <div className="mt-3 text-left">
      {latest && latest.status !== "withdrawn" && (
        <p className="mb-2 rounded-lg bg-black/30 p-2 text-[11px] text-white/80">
          {latest.status === "approved"
            ? latest.replacement_winner_username ? "A redraw was approved. The winner shown was drawn by PullBid Live." : "A redraw was approved, but nobody else had entered."
            : "Your last redraw request was declined. The winner stands."}
        </p>
      )}
      {!open ? (
        <button onClick={() => setOpen(true)} className="w-full rounded-xl py-1.5 text-[11px] font-semibold text-white/70 underline-offset-2 hover:text-white hover:underline">
          Problem with this winner? Request a redraw
        </button>
      ) : (
        <div className="rounded-xl bg-black/40 p-3 text-white">
          <p className="text-[11px] text-white/80">PullBid Live reviews every request. You cannot choose the new winner; if approved, it is drawn at random from the other entrants and the original result stays on record.</p>
          <label className="mt-2 block text-[11px] font-bold" htmlFor="redraw-reason">Reason</label>
          <select id="redraw-reason" value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-lg bg-white/10 px-2 py-2 text-xs text-white outline-hidden">
            <option value="" className="text-black">Choose a reason…</option>
            {REDRAW_REASONS.map((r) => <option key={r.code} value={r.code} className="text-black">{r.label}</option>)}
          </select>
          <label className="mt-2 block text-[11px] font-bold" htmlFor="redraw-detail">What happened</label>
          <textarea id="redraw-detail" value={detail} onChange={(e) => setDetail(e.target.value.slice(0, REDRAW_DETAIL_MAX))} rows={3}
            placeholder="Describe what happened and what you have already tried" className="mt-1 w-full rounded-lg bg-white/10 px-2 py-2 text-xs text-white outline-hidden placeholder:text-white/40" />
          <div className="mt-2 flex gap-2">
            <button onClick={() => setOpen(false)} className="flex-1 rounded-lg bg-white/10 py-2 text-xs font-bold text-white">Cancel</button>
            <button onClick={send} disabled={busy} className="flex-1 rounded-lg bg-amber-400 py-2 text-xs font-extrabold text-black disabled:opacity-50">Send request</button>
          </div>
        </div>
      )}
    </div>
  );
}
