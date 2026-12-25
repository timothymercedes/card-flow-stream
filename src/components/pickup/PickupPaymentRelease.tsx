import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { money } from "@/lib/pickupCenter";
import { getPickupPaymentRelease, setPickupIdCheckLimit, setPickupRelease } from "@/lib/pickupRelease.functions";

/**
 * Owner only: opens or closes real Local Pickup payments and real (billed) ID checks on the published site. The
 * database decides who the Owner is, asks for the personal staff code and keeps every change with its note.
 */
export function PickupPaymentRelease() {
  const qc = useQueryClient();
  const read = useServerFn(getPickupPaymentRelease), save = useServerFn(setPickupRelease), saveLimit = useServerFn(setPickupIdCheckLimit);
  const [note, setNote] = useState("");
  const [limit, setLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const release = useQuery({ queryKey: ["pickup-payment-release"], queryFn: () => read() });
  const r = release.data;
  if (!r || (!r.applied && r.reason === "owner_only")) return null;
  if (!r.applied) return <section data-testid="pickup-payment-release" className="pb-panel space-y-1 p-4"><h2 className="font-semibold">Real payments and ID checks</h2><p className="text-sm text-muted-foreground">Closed. The database change for real Local Pickup payments and ID checks is prepared and waits for the Owner's approval. Until then the live site shows "Local Pickup checkout isn't open yet" and no ID check can start.</p></section>;
  const done = (message: string) => { toast.success(message); setNote(""); setLimit(""); void qc.invalidateQueries({ queryKey: ["pickup-payment-release"] }); };
  const guard = () => { if (note.trim().length < 10) { toast.error("Write a note of at least 10 characters."); return false; } return true; };
  const change = async (what: "payments" | "id_checks", on: boolean) => {
    if (!guard()) return;
    const ask = what === "payments"
      ? (on ? "Open real Local Pickup payments on the live site? Buyers will be charged real money and each seller's earnings go to that seller's payment account." : "Close real Local Pickup payments? New checkouts stop at once. Pickups already paid still finish and can be refunded.")
      : (on ? "Open real ID checks? Stripe bills PullBid Live for every check a member finishes (its published U.S. price is $1.50 per check; the first 50 are free)." : "Close real ID checks? No new check can start. Checks already under way are still recorded.");
    if (!confirm(ask)) return;
    setBusy(true);
    try { const res = await save({ data: { what, on, note } }); if (!res.ok) toast.error(res.message); else done(what === "payments" ? (on ? "Real Local Pickup payments are open" : "Real Local Pickup payments are closed") : (on ? "Real ID checks are open" : "Real ID checks are closed")); }
    catch { toast.error("The change could not be saved. Nothing was changed."); }
    finally { setBusy(false); }
  };
  const changeLimit = async () => {
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 10) { toast.error("The limit must be between 1 and 10."); return; }
    if (!guard()) return;
    setBusy(true);
    try { const res = await saveLimit({ data: { limit: n, note } }); if (!res.ok) toast.error(res.message); else done("ID check limit saved"); }
    catch { toast.error("The change could not be saved. Nothing was changed."); }
    finally { setBusy(false); }
  };
  const chip = (on: boolean, label: string) => <span className={`pb-chip ${on ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{label}</span>;
  return <section data-testid="pickup-payment-release" className="pb-panel space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Real payments and ID checks</h2>
      <div className="flex flex-wrap gap-1.5">{chip(r.programmeOn, r.programmeOn ? "Local Pickup: on" : "Local Pickup: off")}{chip(r.livePayments, r.livePayments ? "Payments: open on the live site" : "Payments: closed")}{chip(r.paidIdChecks, r.paidIdChecks ? "ID checks: open" : "ID checks: closed")}</div></div>
    <p className="text-sm text-muted-foreground">Real pickups paid: {r.realPaidPickups} · received {money(r.realPaidCents)} · waiting for payment: {r.realWaiting}. Real ID checks finished: {r.idChecksFinished} (passed {r.idChecksPassed}) · under way: {r.idChecksOpen}. Test payments and test checks are never counted here.</p>
    <p className="text-xs text-muted-foreground">A member needs an approved ID before buying or selling a pickup, so open ID checks first. Local Pickup itself is switched on and off under Local Pickup Protection. Each finished real ID check is billed to PullBid Live by Stripe; a member may fail {r.idCheckLimit} checks in 30 days before staff must help.</p>
    <div className="space-y-1"><Label htmlFor="pickup-release-note">Note for the record</Label><Input id="pickup-release-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Why this is being changed" /></div>
    <div className="flex flex-wrap gap-2">
      <Button variant={r.paidIdChecks ? "outline" : "default"} disabled={busy} onClick={() => void change("id_checks", !r.paidIdChecks)}>{r.paidIdChecks ? "Close real ID checks" : "Open real ID checks"}</Button>
      <Button variant={r.livePayments ? "outline" : "default"} disabled={busy} onClick={() => void change("payments", !r.livePayments)}>{r.livePayments ? "Close real payments" : "Open real payments"}</Button>
    </div>
    <div className="flex flex-wrap items-end gap-2"><div className="space-y-1"><Label htmlFor="pickup-id-limit">Failed ID checks allowed in 30 days</Label><Input id="pickup-id-limit" inputMode="numeric" className="w-28" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={String(r.idCheckLimit)} /></div>
      <Button variant="outline" disabled={busy || !limit} onClick={() => void changeLimit()}>Save limit</Button></div>
  </section>;
}
