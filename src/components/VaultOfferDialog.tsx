import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Clock, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { makeVaultOffer } from "@/lib/vaultOffers.functions";
import { offerAmountCheck, VAULT_OFFER_HOURS } from "@/lib/vaultOffers";
import { memberErrorText, tx } from "@/lib/phase2Text";

export type VaultOfferTarget = { ownerId: string; ownerName: string | null; cardId: string | null; itemName: string | null };

/** Make an offer on one Vault item, or on a member's whole eligible collection. Nothing is charged here. */
export function VaultOfferDialog({ target, onClose }: { target: VaultOfferTarget | null; onClose: () => void }) {
  const send = useServerFn(makeVaultOffer);
  const [text, setText] = useState("");
  const [hours, setHours] = useState<(typeof VAULT_OFFER_HOURS)[number]>(24);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(""); setHours(24); setBusy(false); }, [target?.ownerId, target?.cardId]);
  const check = offerAmountCheck(text);
  const whole = !!target && target.cardId === null;

  async function submit() {
    if (!target || !check.ok) return;
    setBusy(true);
    try {
      const r = await send({ data: { ownerId: target.ownerId, cardId: target.cardId, cents: check.cents, hours } });
      if (r.ok) { toast.success(r.message); onClose(); } else toast.error(memberErrorText(r.message, "The offer could not be sent. Nothing was changed."));
    } catch { toast.error(tx("The offer could not be sent. Nothing was changed.")); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{whole ? tx("Offer for the whole collection") : tx("Make an offer")}</DialogTitle>
          <DialogDescription className="truncate">{whole ? `Every item ${target?.ownerName ? `@${target.ownerName}` : "this member"} has opened to whole-collection offers` : target?.itemName}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div>
            <Label htmlFor="vault-offer-amount">{tx("Your offer (USD)")}</Label>
            <Input id="vault-offer-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={text} onChange={(e) => setText(e.target.value)} />
            {text && !check.ok && <p className="mt-1 text-[11px] text-destructive">{check.message}</p>}
          </div>
          <div>
            <Label className="flex items-center gap-1"><Clock className="h-3 w-3" />{tx("Offer expires in")}</Label>
            <div className="mt-1.5 grid grid-cols-5 gap-1.5" role="group" aria-label={tx("Offer length")}>
              {VAULT_OFFER_HOURS.map((h) => (
                <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)} className={`min-h-9 rounded-lg border text-xs font-bold ${hours === h ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted/40"}`}>{h}h</button>
              ))}
            </div>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-[11px] text-muted-foreground">
            <li>{tx("Sending an offer charges nothing. You pay only at checkout, after an offer is accepted.")}</li>
            <li>{whole ? tx("If accepted, the items are held for you and you have 30 minutes to pay. Shipping and sales tax are added at checkout.") : tx("If accepted, the item is held for you and you have 30 minutes to pay. Shipping and sales tax are added at checkout.")}</li>
            {whole && <li>{tx("The owner's list can change before they answer. An acceptance holds every listed item together, or none.")}</li>}
          </ul>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx("Cancel")}</Button>
            <Button type="submit" disabled={!check.ok || busy}>{busy ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />{tx("Sending…")}</> : tx("Send offer")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
