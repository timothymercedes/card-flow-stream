// Owner shipping management: postage sellers owe (free shipping, their own promotions, their packaging details),
// collected from seller earnings. Totals for the Owner and Admins; the switch belongs to the Owner; a disputed
// charge is decided here and never by the seller it concerns.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { decidePostageFn, getPostageOverviewFn, setPostageSettingsFn } from "@/lib/sellerPostage.functions";
import { POSTAGE_REASON_LABEL, type PostageOverview } from "@/lib/sellerPostage";

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
export function SellerPostageCard() {
  const read = useServerFn(getPostageOverviewFn), decide = useServerFn(decidePostageFn), save = useServerFn(setPostageSettingsFn);
  const [r, setR] = useState<PostageOverview | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => read().then((v) => { if (v) setR(v); else setErr("Not allowed"); }).catch(() => setErr("Seller-owed postage could not be read."));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  async function toggle(enabled: boolean, hours: number) {
    const reason = window.prompt(`${enabled ? "Switch on" : "Switch off"} collection of seller-owed postage? Amounts already recorded stay on record. Reason:`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      const res = await save({ data: { enabled, disputeHours: hours, reason: reason.trim() } });
      if (res.ok) { toast.success(`Collection ${enabled ? "switched on" : "switched off"}.`); await load(); } else toast.error(res.error);
    } catch { toast.error("The change could not be saved."); } finally { setBusy(false); }
  }
  async function settle(chargeId: string, charged: number) {
    const answer = window.prompt(`Reviewed amount the seller owes, in dollars (0 cancels the charge; at most ${usd(charged)}):`);
    if (answer == null) return;
    const amountCents = Math.round(Number(answer) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 0 || amountCents > charged) { toast.error(`Enter an amount from 0 to ${usd(charged)}.`); return; }
    const note = window.prompt("Reason for this decision (the seller sees it):");
    if (!note || note.trim().length < 3) return;
    setBusy(true);
    try {
      const res = await decide({ data: { chargeId, amountCents, note: note.trim() } });
      if (res.ok) { toast.success(res.returnedCents > 0 ? `Decision saved. ${usd(res.returnedCents)} went back to the seller's earnings.` : "Decision saved."); await load(); } else toast.error(res.error);
    } catch { toast.error("The decision could not be saved."); } finally { setBusy(false); }
  }

  return (
    <Card className="p-4" data-testid="seller-postage">
      <h2 className="mb-1 font-semibold">Seller-owed postage</h2>
      <p className="mb-3 text-xs text-muted-foreground">Postage PullBid Live paid for a seller's free shipping, a seller's own promotion, or a seller's packaging details. It is kept from that seller's own earnings, one itemized line per postage purchase, never from a card or bank account and never for orders paid before collection began.</p>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {!r && !err && <p className="text-sm text-muted-foreground">Checking…</p>}
      {r && !r.installed && <p className="rounded bg-amber-500/10 p-2 text-xs text-amber-500">Collection is not installed yet. Postage that sellers owe is only reported for review until it is.</p>}
      {r && r.installed && <div className="space-y-3 text-sm">
        <div className="grid gap-1 sm:grid-cols-2">
          <p>Collection: <strong className={r.enabled ? "text-emerald-500" : "text-destructive"}>{r.enabled ? "On" : "Off"}</strong></p>
          <p>Time a seller has to dispute: <strong>{r.disputeHours} hours</strong></p>
          <p>Counts orders paid from: <strong>{new Date(r.effectiveFrom).toLocaleString()}</strong></p>
          <p>Collects: <strong>{r.environment === "production" ? "Real postage only" : "Test postage (team test copy)"}</strong></p>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {([["Charged", r.totals.chargedCents], ["Owed after reviews", r.totals.owedCents], ["Kept from earnings", r.totals.keptCents], ["Still to collect", r.totals.outstandingCents], ["Under dispute", r.totals.disputedCents]] as const).map(([label, cents]) => (
            <div key={label} className="rounded-lg border border-border p-2"><p className="text-[11px] text-muted-foreground">{label}</p><p className="text-lg font-bold tabular-nums">{usd(cents)}</p></div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{r.totals.charges} charge{r.totals.charges === 1 ? "" : "s"} on real postage.{r.totals.returnDueCents > 0 ? ` ${usd(r.totals.returnDueCents)} is due back to sellers and needs your review.` : ""}{r.complete ? "" : " Only the newest 2,000 charges are counted."}</p>
        {r.isOwner && <Button size="sm" variant="outline" disabled={busy} onClick={() => toggle(!r.enabled, r.disputeHours)}>{r.enabled ? "Switch collection off" : "Switch collection on"}</Button>}
        <div>
          <h3 className="font-semibold">Waiting for a decision</h3>
          {r.review.length === 0 ? <p className="text-muted-foreground">Nothing is disputed.</p> : <ul className="space-y-2 text-xs">
            {r.review.map((c) => (
              <li key={c.id} className="rounded-lg border border-border p-2">
                <p className="font-semibold">{c.sellerName ? `@${c.sellerName}` : c.sellerId.slice(0, 8)} · order {c.orderId.slice(0, 8)} · {POSTAGE_REASON_LABEL[c.reason]}</p>
                <p>Postage {usd(c.postageCents)} · buyer paid {usd(c.buyerPaidCents)} · seller's part {usd(c.amountCents)} · kept {usd(c.keptCents)}{c.returnDueCents > 0 ? ` · due back ${usd(c.returnDueCents)}` : ""}</p>
                {c.disputeNote && <p className="mt-1 break-words text-muted-foreground">Seller: {c.disputeNote}</p>}
                {c.state === "disputed" && <Button size="sm" variant="outline" className="mt-1" disabled={busy} onClick={() => settle(c.id, c.amountCents)}>Decide</Button>}
              </li>
            ))}
          </ul>}
        </div>
      </div>}
    </Card>
  );
}
