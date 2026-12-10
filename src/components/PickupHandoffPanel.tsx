import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HandHelping } from "lucide-react";
import { confirmPickupHandoffFn, getPickupHandoffsFn } from "@/lib/pickupHandoff.functions";
import { cleanPickupCode, pickupCodeProblem, type PickupInfo } from "@/lib/pickupHandoff";

/** Loads pickup details for the member's own orders. Empty until local pickup is switched on. */
export function usePickupHandoffs(orderIds: string[], refreshKey = 0): Record<string, PickupInfo> {
  const read = useServerFn(getPickupHandoffsFn);
  const [map, setMap] = useState<Record<string, PickupInfo>>({});
  const key = orderIds.join(",");
  useEffect(() => {
    let live = true;
    if (!key) { setMap({}); return; }
    read({ data: { orderIds: key.split(",").slice(0, 500) } })
      .then((rows) => { if (live) setMap(Object.fromEntries(rows.map((r) => [r.orderId, r]))); })
      .catch(() => { if (live) setMap({}); });
    return () => { live = false; };
  }, [key, refreshKey, read]);
  return map;
}

export function PickupHandoffPanel({ info, paid, onDone }: { info: PickupInfo | undefined; paid: boolean; onDone: () => void }) {
  const confirm = useServerFn(confirmPickupHandoffFn);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  if (!info) return null;
  const box = "mt-2 rounded-lg border border-border bg-muted/40 p-3 text-[11px]";
  if (info.pickedUpAt) {
    return <div className={box}><p className="font-semibold text-emerald-400">✓ Picked up in person on {new Date(info.pickedUpAt).toLocaleDateString()}</p></div>;
  }
  if (info.role === "buyer") {
    return (
      <div className={box}>
        <p className="flex items-center gap-1.5 font-semibold text-foreground"><HandHelping className="h-3.5 w-3.5" /> Local pickup</p>
        {info.code ? (
          <>
            <p className="mt-2 text-center font-mono text-2xl font-bold tracking-[0.4em] text-primary" aria-label="Your pickup code">{info.code}</p>
            <p className="mt-2 text-muted-foreground">Show this code to the seller only when you have the item in your hands. Giving the code completes the order and releases your payment to the seller.</p>
          </>
        ) : (
          <p className="mt-1 text-muted-foreground">Your pickup code appears here once the order is paid.</p>
        )}
      </div>
    );
  }
  if (!paid) return <div className={box}><p className="text-muted-foreground">Local pickup — waiting for the buyer's payment.</p></div>;
  async function submit() {
    const problem = pickupCodeProblem(code);
    if (problem) return toast.error(problem);
    if (!info) return;
    setBusy(true);
    const r = await confirm({ data: { orderId: info.orderId, code } }).catch(() => ({ ok: false as const, unavailable: false as const, error: "Couldn't confirm the pickup. Please try again." }));
    setBusy(false);
    if (r.ok) { toast.success(r.already ? "This pickup was already confirmed" : "Pickup confirmed"); setCode(""); onDone(); return; }
    toast.error(r.unavailable ? "Local pickup isn't switched on yet." : r.error);
    setCode("");
  }
  return (
    <div className={box}>
      <p className="flex items-center gap-1.5 font-semibold text-foreground"><HandHelping className="h-3.5 w-3.5" /> Local pickup</p>
      <p className="mt-1 text-muted-foreground">Hand over the item, then ask the buyer for their 6-digit code. Entering it completes the order.</p>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          value={code} onChange={(e) => setCode(cleanPickupCode(e.target.value))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Buyer's pickup code"
          className="min-w-0 rounded-md border border-border bg-background px-3 py-2 text-center font-mono text-sm tracking-[0.3em]"
        />
        <button onClick={submit} disabled={busy || code.length !== 6} className="shrink-0 rounded-md bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          {busy ? "Checking…" : "Confirm pickup"}
        </button>
      </div>
    </div>
  );
}
