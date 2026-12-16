import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { savePickupPlaceFn } from "@/lib/pickupSelling.functions";
import { pickupPlaceReady, type PickupPlaceDraft } from "@/lib/pickupPlaceForm";

const blank: PickupPlaceDraft = { label: "", address: "", city: "", state: "", postalCode: "", areaLabel: "" };

/**
 * One form for adding a private pickup place, shared by Seller Hub settings and the listing editor, so both save
 * through the same server check. It never touches the surrounding listing; it only reports the new place's id.
 */
export function PickupPlaceForm({ onSaved, onCancel, compact }: { onSaved: (id: string) => void; onCancel?: () => void; compact?: boolean }) {
  const save = useServerFn(savePickupPlaceFn);
  const [form, setForm] = useState(blank);
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = pickupPlaceReady(form);
  const useMyLocation = () => {
    if (!navigator.geolocation) { toast.error("This device can't share its location."); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setPoint({ latitude: p.coords.latitude, longitude: p.coords.longitude }); toast.success("Map position set from where you are standing."); },
      () => toast.error("Location permission is needed to set the map position."), { enableHighAccuracy: true, timeout: 15000 });
  };
  const field = (key: keyof PickupPlaceDraft, label: string, placeholder: string, max: number) => (
    <label className="block min-w-0 text-xs font-semibold">{label}
      <Input className="mt-1" aria-label={label} value={form[key]} maxLength={max} placeholder={placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const r = await save({ data: { id: null, label: form.label.trim() || null, address: form.address.trim(), city: form.city.trim(), state: form.state.trim().toUpperCase(), postalCode: form.postalCode.trim(), areaLabel: form.areaLabel.trim(), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null } });
      if (!r.ok) { toast.error(r.error); return; }
      toast.success("Pickup address saved.");
      setForm(blank); setPoint(null); onSaved(r.id);
    } catch { toast.error("The address could not be saved. Please try again."); } finally { setBusy(false); }
  };
  return (
    <div className={`space-y-2 rounded-lg border border-border p-2 ${compact ? "" : "bg-card"}`} data-testid="pickup-place-form">
      <p className="text-xs font-bold">Add pickup address</p>
      {field("label", "Nickname (only you see it)", "My shop", 60)}
      {field("address", "Street address", "77 Elm Street", 200)}
      <div className="grid grid-cols-[minmax(0,1fr)_4rem_6rem] gap-2">{field("city", "City", "Buffalo", 80)}{field("state", "State", "NY", 2)}{field("postalCode", "ZIP", "14216", 10)}</div>
      {field("areaLabel", "Public area shoppers see", "North Buffalo, NY", 80)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={useMyLocation}><MapPin className="mr-1 h-3.5 w-3.5" />{point ? "Map position set from device — set again" : "Optional: use my device location"}</Button>
        <Button type="button" size="sm" disabled={busy || !ready} onClick={() => void submit()}>{busy ? "Saving…" : "Save address"}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
      {!point && <p className="text-[11px] text-muted-foreground">You don't need to be there: we check the address and place it on the map when you save. Buyers only ever see the public area.</p>}
    </div>
  );
}
