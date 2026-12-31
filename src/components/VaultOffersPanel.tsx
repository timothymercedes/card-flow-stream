import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Loader2, Repeat2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OfferCountdown } from "@/components/OfferCountdown";
import { cancelAcceptedVaultOffer, getMyVaultOffers, prepareVaultOfferOrder, respondVaultOffer } from "@/lib/vaultOffers.functions";
import { vaultCounterCheck, vaultOfferActions, type VaultOfferAction, type VaultOfferRole, type VaultOfferRow, type VaultOfferState } from "@/lib/vaultOffers";
import type { OfferLength } from "@/lib/listingCounter";
import { OfferDurationPicker } from "@/components/OfferDurationPicker";
import { tx } from "@/lib/phase2Text";
import { OfferHistory } from "@/components/OfferHistory";
import { ProceedsEstimate } from "@/components/seller/ProceedsEstimate";

const money = (c: number | null) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const CLOSED: Record<Exclude<VaultOfferState, "open">, string> = { accepted: tx("Accepted — waiting for payment"), paid: tx("Paid"), declined: tx("Declined"), cancelled: tx("Withdrawn"), expired: tx("Expired") };

/**
 * A member's Vault offers for one side: `owner` = offers received on their Vault, `buyer` = offers they sent.
 * Renders nothing while Vault offers are not switched on or there is nothing to show.
 */
export function VaultOffersPanel({ userId, side, view = "all" }: { userId: string; side: VaultOfferRole; view?: "all" | "active" | "history" }) {
  const load = useServerFn(getMyVaultOffers), respond = useServerFn(respondVaultOffer);
  const prepare = useServerFn(prepareVaultOfferOrder), cancelAccepted = useServerFn(cancelAcceptedVaultOffer);
  const navigate = useNavigate();
  const [rows, setRows] = useState<VaultOfferRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [counterFor, setCounterFor] = useState<VaultOfferRow | null>(null);
  const [text, setText] = useState("");
  const [counterHours, setCounterHours] = useState<OfferLength>(24);

  const refresh = useCallback(async () => {
    try { const r = await load(); setFailed(r.failed); setRows(r.available ? r.rows.filter((x) => x.role === side) : []); }
    catch { setFailed(true); setRows((p) => p ?? []); }
  }, [load, side]);
  useEffect(() => { setRows(null); setCounterFor(null); void refresh(); }, [refresh, userId]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60_000); return () => clearInterval(t); }, [refresh]);

  async function act(r: VaultOfferRow, action: VaultOfferAction, cents: number | null = null) {
    setBusy(r.id);
    try { const res = await respond({ data: { offerId: r.id, action, cents, hours: action === "counter" ? counterHours : null } }); if (res.ok) toast.success(res.message); else toast.error(res.message); return res.ok; }
    catch { toast.error(tx("That did not go through. Nothing was changed.")); return false; }
    finally { setBusy(null); void refresh(); }
  }
  async function pay(r: VaultOfferRow) {
    setBusy(r.id);
    try {
      const res = await prepare({ data: { offerId: r.id } });
      if (!res.ok) { toast.error(res.message); if (res.needsAddress) void navigate({ to: "/settings" }); return; }
      if (res.alreadyPaid) { toast.message(tx("This offer is already paid.")); void refresh(); return; }
      void navigate({ to: "/cart" });
    } catch { toast.error(tx("Checkout could not be prepared. Nothing was charged.")); }
    finally { setBusy(null); }
  }
  async function cancelHeld(r: VaultOfferRow) {
    setBusy(r.id);
    try { const res = await cancelAccepted({ data: { offerId: r.id } }); if (res.ok) toast.success(res.message); else toast.error(res.message); }
    catch { toast.error(tx("That did not go through. Nothing was changed.")); }
    finally { setBusy(null); void refresh(); }
  }
  const counterCheck = counterFor ? vaultCounterCheck(counterFor.role, counterFor.amountCents, counterFor.counterCents, text) : null;

  if (failed && rows !== null && rows.length === 0) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{tx("Your Vault offers could not be loaded. Please refresh.")}</p>;
  if (!rows || rows.length === 0) return null;

  const visibleRows = rows.filter(r => view === 'all' || (view === 'active' ? ['open','accepted'].includes(r.state) : !['open','accepted'].includes(r.state)));
  if (!visibleRows.length) return null;
  return (
    <section aria-label={side === "owner" ? tx("Offers on my Vault") : tx("My Vault offers")} data-testid={`vault-offers-${side}`} className="space-y-2">
      <h3 className="text-sm font-bold">{side === "owner" ? tx("Offers on my Vault") : tx("My Vault offers")}</h3>
      <ul className="space-y-2">
        {visibleRows.map((r) => {
          const can = vaultOfferActions(r);
          const title = r.kind === "whole" ? tx("Whole collection · {{count}} items", { count: r.items.length }) : r.items[0] ?? tx("Vault item");
          return (
            <li key={r.id} data-testid="vault-offer-row" className="rounded-lg border bg-card p-2.5">
              <p className="truncate text-sm font-semibold">{title}</p>
              <p className="truncate text-xs text-muted-foreground">{side === "owner" ? tx("From") : tx("To")} {r.otherName ? <Link to="/@{$username}" params={{ username: r.otherName }} className="font-semibold text-foreground underline-offset-2 hover:underline">@{r.otherName}</Link> : "a member"}</p>
              {r.kind === "whole" && r.items.length > 0 && (
                <details className="mt-1 text-xs"><summary className="cursor-pointer text-muted-foreground">{tx("Items in this offer")}</summary><ul className="mt-1 list-disc space-y-0.5 pl-5">{r.items.map((n, i) => <li key={`${n}-${i}`} className="truncate">{n}</li>)}</ul></details>
              )}
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
                <div><dt className="text-muted-foreground">{r.state === "accepted" || r.state === "paid" ? tx("Agreed price") : side === "owner" ? tx("Buyer's offer") : tx("Your offer")}</dt><dd className="font-bold">{money(r.amountCents)}</dd></div>
                {r.counterCents != null && <div><dt className="text-muted-foreground">{side === "owner" ? tx("Your counteroffer") : tx("Owner's price")}</dt><dd className="font-bold text-primary">{money(r.counterCents)}</dd></div>}
                {r.state === "open" && r.expiresAt && <div><dt className="text-muted-foreground">{r.myTurn ? tx("Answer within") : tx("Waiting for their answer")}</dt><dd className="font-semibold"><OfferCountdown to={r.expiresAt} onExpire={() => void refresh()} compact /></dd></div>}
                {r.state === "accepted" && r.payBy && <div><dt className="text-muted-foreground">{side === "buyer" ? tx("Pay within") : tx("Buyer pays within")}</dt><dd className="font-semibold"><OfferCountdown to={r.payBy} onExpire={() => void refresh()} compact /></dd></div>}
              </dl>
              {r.state !== "open" && <p className="mt-1 text-xs font-semibold">{CLOSED[r.state]}</p>}
              {r.state === "accepted" && <p className="mt-1 text-[11px] text-muted-foreground">{side === "buyer" ? tx("The items are held for you. Shipping and sales tax are added at checkout. If you do not pay in time the offer ends and you are not charged.") : tx("The items are held and cannot be sold, listed or traded elsewhere until the buyer pays or the time runs out.")}</p>}
              {r.state === "accepted" && side === "buyer" && (
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => void cancelHeld(r)}><X className="mr-1 h-3 w-3" />{tx("Cancel offer")}</Button>
                  <Button size="sm" disabled={busy === r.id} onClick={() => void pay(r)}>{busy === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <>Pay {money(r.amountCents)} now</>}</Button>
                </div>
              )}
              {r.state === "open" && side === "owner" && can.accept && <ProceedsEstimate priceCents={r.amountCents} />}
              {r.state === "open" && (
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  {can.decline && <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => void act(r, "decline")}><X className="mr-1 h-3 w-3" />{r.myTurn ? tx("Decline") : tx("Withdraw and decline")}</Button>}
                  {can.withdraw && <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => void act(r, "cancel")}><X className="mr-1 h-3 w-3" />{tx("Withdraw offer")}</Button>}
                  {can.counter && <Button size="sm" variant="secondary" disabled={busy === r.id} onClick={() => { setText(""); setCounterHours(24); setCounterFor(r); }}><Repeat2 className="mr-1 h-3 w-3" />{tx("Counter")}</Button>}
                  {can.accept && <Button size="sm" disabled={busy === r.id} onClick={() => void act(r, "accept")}>{busy === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <><Check className="mr-1 h-3 w-3" />Accept {money(side === "owner" ? r.amountCents : r.counterCents)}</>}</Button>}
                </div>
              )}
              <OfferHistory offerId={r.id} kind="vault" viewer={r.role === "buyer" ? "buyer" : "seller"} outcome={r.state} />
            </li>
          );
        })}
      </ul>

      <Dialog open={!!counterFor} onOpenChange={(o) => { if (!o && busy === null) setCounterFor(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">{counterFor?.role === "owner" ? tx("Send a counteroffer") : tx("Send a new offer")}</DialogTitle>
            <DialogDescription>{counterFor ? `${counterFor.role === "owner" ? tx("Buyer's offer") : tx("Your last offer")} ${money(counterFor.amountCents)}${counterFor.counterCents != null ? ` · ${counterFor.role === "owner" ? "your last price" : "owner's price"} ${money(counterFor.counterCents)}` : ""}` : ""}</DialogDescription>
          </DialogHeader>
          {counterFor && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!counterCheck?.ok) return; const r = counterFor; void act(r, "counter", counterCheck.cents).then((ok) => { if (ok) setCounterFor(null); }); }}>
              <div>
                <Label htmlFor="vault-counter-amount">{tx("Your price (USD)")}</Label>
                <Input id="vault-counter-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={text} onChange={(e) => setText(e.target.value)} />
                {text && counterCheck && !counterCheck.ok && <p className="mt-1 text-[11px] text-destructive">{counterCheck.message}</p>}
              </div>
              {counterFor.role === "owner" && counterCheck?.ok && <ProceedsEstimate priceCents={counterCheck.cents} label={tx("If the buyer accepts {{price}}", { price: money(counterCheck.cents) })} />}
              <OfferDurationPicker value={counterHours} onChange={setCounterHours} disabled={busy !== null} />
              <p className="text-[11px] text-muted-foreground">{tx("This counteroffer starts a fresh window with the length you choose. Nothing is held or charged until an offer is accepted.")}</p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setCounterFor(null)}>{tx("Cancel")}</Button>
                <Button type="submit" disabled={!counterCheck?.ok || busy !== null}>{busy === counterFor.id ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />{tx("Sending…")}</> : tx("Send")}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
