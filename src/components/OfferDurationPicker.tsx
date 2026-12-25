import { Clock } from "lucide-react";
import { Label } from "@/components/ui/label";
import { OFFER_LENGTH_HOURS, type OfferLength } from "@/lib/listingCounter";
import { tx } from "@/lib/phase2Text";

/** The five Owner-approved counteroffer lengths. Sending a counter starts a fresh window. */
export function OfferDurationPicker({ value, onChange, disabled = false }: { value: OfferLength; onChange: (hours: OfferLength) => void; disabled?: boolean }) {
  return (
    <div>
      <Label className="flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{tx("Response window")}</Label>
      <div className="mt-1.5 grid grid-cols-5 gap-1.5" role="group" aria-label={tx("Choose how long this counteroffer stays open.")}>
        {OFFER_LENGTH_HOURS.map((h) => (
          <button key={h} type="button" aria-pressed={value === h} disabled={disabled} onClick={() => onChange(h)}
            className={`min-h-9 rounded-lg border px-2 py-2 text-xs font-bold ${value === h ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted/40"}`}>
            {h}h
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{tx("Choose how long this counteroffer stays open.")}</p>
    </div>
  );
}
