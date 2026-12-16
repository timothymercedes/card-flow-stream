import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, MapPin } from "lucide-react";
import { PickupCard } from "@/components/pickup/PickupCard";
import { pickupStep, type PickupSummary } from "@/lib/pickupCenter";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const NEXT: Record<string, string> = {
  schedule: "Propose an appointment", answer: "Answer the proposed time", waiting_answer: "Waiting for an answer",
  expired: "Agree on a new time", identity: "ID check", live_check: "Take your safety selfie", wait_live: "Waiting for the other safety selfie",
  safety_code: "Create your safety code", arrive: "Confirm your arrival", wait_other: "Waiting for the other person to arrive",
  inspect: "Inspect and accept the item", handover: "Complete the handover", safe_exit: "Confirm your safe departure", paused: "Paused for review",
};

/** The whole pickup workflow inside the order itself, opened with one Continue Pickup button. */
export function ContinuePickup({ p, from, focus, onChanged }: { p: PickupSummary; from: "orders" | "store"; focus: boolean; onChanged: () => void }) {
  useTxLanguage();
  const step = pickupStep(p);
  const done = step === "complete" || step === "closed";
  const [open, setOpen] = useState(focus || step === "safe_exit");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus) { setOpen(true); ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }); } }, [focus]);
  return (
    <div ref={ref} className="mt-2 space-y-2" data-testid={`continue-pickup-${p.orderId}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-bold ${done ? "bg-muted" : "bg-primary text-primary-foreground"}`}>
        <MapPin className="h-4 w-4 shrink-0" />
        <span className="min-w-0"><span className="block">{tx(done ? "View pickup" : "Continue Pickup")}</span>{!done && NEXT[step] && <span className="block truncate text-[11px] font-medium opacity-90">{tx("Next")}: {tx(NEXT[step]!)}</span>}</span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </button>
      {open && <PickupCard p={p} from={from} onChanged={onChanged} />}
    </div>
  );
}
