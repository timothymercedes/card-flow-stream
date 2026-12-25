import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getMyPickupIdCheck, startMyPickupIdCheck } from "@/lib/pickupRelease.functions";
import type { IdCheckState } from "@/lib/pickupRelease";
import { tx, useTxLanguage } from "@/lib/phase2Text";

type View = { state: IdCheckState; reason: string | null; canStart: boolean; test: boolean };

/**
 * The member's one-time government ID check for Local Pickup. The server decides everything: this card shows where the
 * check stands and opens the ID check provider's own page. Nothing is shown while ID checks are closed and the member
 * has not started one, so pages look exactly as before until the Owner opens them.
 */
export function PickupIdCheck({ from = "pickup", listingId, onVerified }: { from?: "pickup" | "checkout"; listingId?: string; onVerified?: () => void }) {
  useTxLanguage();
  const read = useServerFn(getMyPickupIdCheck), start = useServerFn(startMyPickupIdCheck);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    read().then((r) => { if (!live || !r.ok) return; setView({ state: r.state, reason: r.reason, canStart: r.canStart, test: r.test }); if (r.state === "verified") onVerified?.(); }).catch(() => { /* the card stays hidden */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, tick]);
  // While the provider is still reviewing, ask again every 5 seconds so the page moves on by itself.
  useEffect(() => {
    if (view?.state !== "processing") return;
    const t = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, [view?.state]);

  async function go() {
    setBusy(true);
    try {
      const r = await start({ data: { from, ...(listingId ? { listingId } : {}) } });
      if (!r.ok) { toast.error(tx("The ID check couldn't be started. Please try again.")); return; }
      if (r.url) { window.location.assign(r.url); return; }
      setTick((n) => n + 1);
    } catch { toast.error(tx("The ID check couldn't be started. Please try again.")); }
    finally { setBusy(false); }
  }

  if (!view) return null;
  const { state, canStart } = view;
  if (state === "verified") return <p data-testid="pickup-id-check" data-state="verified" className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><BadgeCheck className="h-4 w-4 shrink-0 text-primary" />{tx("Your ID is verified for Local Pickup.")}</p>;
  if (!canStart && (state === "none" || state === "closed")) return null;
  return (
    <section data-testid="pickup-id-check" data-state={state} className="pb-panel space-y-2 p-4" role="status">
      <h2 className="flex items-center gap-1.5 text-sm font-bold"><ShieldCheck className="h-4 w-4 shrink-0 text-gold" />{tx("ID check for Local Pickup")}</h2>
      {state === "processing" ? <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 shrink-0 animate-spin" />{tx("Your ID check is being reviewed. This usually takes about a minute.")}</p>
        : <>
          <p className="text-sm text-muted-foreground">{tx("Before you buy or sell with Local Pickup, verify a government ID once with a quick selfie. The check is run by Stripe; PullBid Live never sees or stores your ID or selfie.")}</p>
          {(state === "retry" || state === "limit") && view.reason && <p role="alert" className="text-sm text-destructive">{tx(view.reason)}</p>}
          {view.test && <p className="text-xs text-muted-foreground">{tx("Test ID check: use the test documents on the next page. Nothing real is checked.")}</p>}
          {state === "limit" ? null : canStart ? <Button size="sm" disabled={busy} onClick={go}>{busy && <Loader2 className="animate-spin" />}{tx(state === "open" ? "Continue my ID check" : state === "retry" ? "Try again" : "Verify my ID")}</Button>
            : <p className="text-xs text-muted-foreground">{tx("ID checks for Local Pickup aren't open yet.")}</p>}
        </>}
    </section>
  );
}
