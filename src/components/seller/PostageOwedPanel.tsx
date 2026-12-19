/**
 * Seller Hub → Amounts Owed: postage this seller owes PullBid Live, one line per postage purchase, with what was
 * kept from which order's earnings and the seller's own dispute action. Collected only from earnings, never a card.
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Panel } from "@/components/PageKit";
import { SimpleTable, shortId, useServerLoad, when } from "@/components/pickup/PickupKit";
import { money } from "@/lib/pickupCenter";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { disputeMyPostageFn, getMyPostageFn } from "@/lib/sellerPostage.functions";
import { POSTAGE_REASON_LABEL, POSTAGE_STATUS_LABEL, postageCanDispute, postageKeptCents, postageOutstandingCents, postageStatus, type PostageCharge } from "@/lib/sellerPostage";

export function PostageOwedPanel() {
  useTxLanguage();
  const read = useServerFn(getMyPostageFn), dispute = useServerFn(disputeMyPostageFn);
  const { data, failed, reload } = useServerLoad(() => read(), true);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (failed) return <Panel title={tx("Postage you owe")}><p role="alert" className="py-4 text-center text-xs text-destructive">{tx("Couldn't load your postage charges.")}</p></Panel>;
  if (!data?.installed) return null;
  const now = Date.now();
  const send = async (c: PostageCharge) => {
    setBusy(true); setMessage(null);
    try {
      const r = await dispute({ data: { chargeId: c.id, note } });
      if (r.ok) { setOpen(null); setNote(""); setMessage(tx("Dispute sent. Nothing more is kept while it is reviewed.")); reload(); } else setMessage(tx(r.message));
    } catch { setMessage(tx("The dispute could not be sent. Please try again.")); }
    setBusy(false);
  };
  const outstanding = postageOutstandingCents(data.charges), kept = postageKeptCents(data.charges);
  return (
    <Panel title={tx("Postage you owe")}>
      <div data-testid="postage-owed">
        <p className="mb-2 text-xs text-muted-foreground">{tx("When you offer free shipping or a shipping promotion, or an envelope costs more to mail because of its packaging details, PullBid Live pays the postage first and it comes out of your earnings for that order. It is never taken from your card or bank account, and never for orders paid before this began.")}</p>
        <p className="mb-2 text-xs font-semibold">{tx("Still to come from your earnings: {{amount}}", { amount: money(outstanding) })} · {tx("Kept so far: {{amount}}", { amount: money(kept) })}</p>
        {message && <p role="status" className="mb-2 text-xs font-semibold">{message}</p>}
        <SimpleTable rows={data.charges} rowKey={(r) => r.id} empty={tx("You owe no postage.")} columns={[
          { head: tx("Date"), cell: (r) => when(r.createdAt) }, { head: tx("Order"), cell: (r) => shortId(r.orderId) },
          { head: tx("Reason"), cell: (r) => <>{tx(POSTAGE_REASON_LABEL[r.reason])}{r.test && <span className="ml-1 rounded bg-muted px-1 text-[10px]">{tx("Test postage — never collected")}</span>}<span className="mt-1 block text-muted-foreground">{tx(r.explanation)}</span></> },
          { head: tx("Postage"), right: true, cell: (r) => money(r.postageCents) }, { head: tx("Buyer paid"), right: true, cell: (r) => money(r.buyerPaidCents) },
          { head: tx("Your part"), right: true, cell: (r) => <>{money(r.amountCents)}{r.amountCents !== r.originalCents && <span className="block text-[10px] text-muted-foreground line-through">{money(r.originalCents)}</span>}</> },
          { head: tx("Kept"), right: true, cell: (r) => <>{money(r.keptCents)}{r.keptFrom.length > 0 && <span className="block text-[10px] text-muted-foreground">{r.keptFrom.map((k) => `${shortId(k.orderId)} ${money(k.cents)}`).join(", ")}</span>}</> },
          { head: tx("Status"), cell: (r) => (
            <div className="min-w-[10rem] space-y-1">
              <span>{tx(POSTAGE_STATUS_LABEL[postageStatus(r, now)])}</span>
              {r.decisionNote && <span className="block text-muted-foreground">{r.decisionNote}</span>}
              {postageCanDispute(r, now) && <span className="block text-[10px] text-muted-foreground">{tx("You can dispute this until {{date}}.", { date: when(r.disputeUntil) })}</span>}
              {postageCanDispute(r, now) && open !== r.id && <button type="button" className="block font-semibold text-primary underline" onClick={() => { setOpen(r.id); setNote(""); setMessage(null); }}>{tx("Dispute")}</button>}
              {open === r.id && (
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground" htmlFor={`postage-dispute-${r.id}`}>{tx("Why is this wrong?")}</label>
                  <textarea id={`postage-dispute-${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-md border border-border bg-background p-2 text-xs" />
                  <div className="flex gap-2">
                    <button type="button" disabled={busy || note.trim().length < 10} onClick={() => send(r)} className="rounded-md bg-primary px-2 py-1 font-semibold text-primary-foreground disabled:opacity-50">{busy ? tx("Sending…") : tx("Send dispute")}</button>
                    <button type="button" disabled={busy} onClick={() => setOpen(null)} className="rounded-md border border-border px-2 py-1">{tx("Cancel")}</button>
                  </div>
                </div>
              )}
            </div>
          ) },
        ]} />
      </div>
    </Panel>
  );
}
