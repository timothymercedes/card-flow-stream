import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getOwnerBuyerFeeLabel, setOwnerBuyerFeeLabel } from "@/lib/buyerFeeLabel.functions";
import { BUYER_FEE_LABEL_NAME, COMPLIANCE_NOTE_MIN, type BuyerFeeLabel } from "@/lib/buyerFeeLabel";

/** Owner Finance: the name shown for the buyer's card processing line. Wording only; no amount, rate or payer changes. */
export function BuyerFeeNameCard() {
  const qc = useQueryClient();
  const load = useServerFn(getOwnerBuyerFeeLabel), save = useServerFn(setOwnerBuyerFeeLabel);
  const q = useQuery({ queryKey: ["owner-buyer-fee-label"], retry: false, queryFn: () => load() });
  const [note, setNote] = useState("");
  const change = useMutation({
    mutationFn: (label: BuyerFeeLabel) => save({ data: { label, complianceNote: label === "buyer_platform_fee" ? note : null } }),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.error); return; }
      toast.success("Fee name saved"); setNote("");
      void qc.invalidateQueries({ queryKey: ["owner-buyer-fee-label"] }); void qc.invalidateQueries({ queryKey: ["buyer-fee-label"] });
    },
    onError: () => toast.error("The name could not be changed. Nothing was saved."),
  });
  if (q.isPending) return <Card className="p-4"><p className="text-sm text-muted-foreground">Loading the fee name…</p></Card>;
  if (q.isError || !q.data?.ok) return <Card className="p-4" data-testid="fee-name-refused"><h2 className="font-semibold">Buyer fee name</h2><p className="mt-2 text-sm">This setting could not be read. It is available to the Owner only.</p></Card>;
  const d = q.data, preferred = d.label === "buyer_platform_fee", noteOk = note.trim().length >= COMPLIANCE_NOTE_MIN;
  return (
    <Card className="p-4" data-testid="fee-name-card">
      <h2 className="font-semibold">Buyer fee name</h2>
      <p className="mt-1 text-sm text-muted-foreground">The name buyers see for the card processing line. Changing it changes wording only: no amount, rate or who pays. Emailed receipts and the legal pages still use "Card processing" and must be updated before the preferred name is used.</p>
      <p className="mt-3 text-sm">Current name: <strong data-testid="fee-name-current">{BUYER_FEE_LABEL_NAME[d.label]}</strong></p>
      {preferred ? (
        <div className="mt-3 space-y-2">
          {d.complianceNote && <p className="text-xs text-muted-foreground">Compliance record: {d.complianceNote}</p>}
          <Button variant="outline" size="sm" disabled={change.isPending} onClick={() => change.mutate("card_processing")}>Return to "Card processing"</Button>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <Label htmlFor="fee-name-note">Compliance record (required to use "Buyer Platform Fee")</Label>
          <Textarea id="fee-name-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Who at Stripe and which legal counsel confirmed the name and fee structure, and when." />
          <p className="text-xs text-muted-foreground">Card networks treat a fee charged only on credit cards as a surcharge whatever it is called. Use this only after Stripe and legal counsel have confirmed it in writing.</p>
          <Button size="sm" disabled={!noteOk || change.isPending} onClick={() => change.mutate("buyer_platform_fee")}>Use "Buyer Platform Fee"</Button>
        </div>
      )}
      {d.history.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold">Change history</h3>
          <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
            {d.history.map((h) => <li key={h.id}>{new Date(h.at).toLocaleString()} · {BUYER_FEE_LABEL_NAME[h.from]} → {BUYER_FEE_LABEL_NAME[h.to]}{h.note && h.to === "buyer_platform_fee" ? ` · ${h.note}` : ""}</li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}
