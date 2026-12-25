import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, MapPin, Plus } from "lucide-react";
import { toast } from "sonner";
import { changeReturnAddress, listReturnAddresses, saveReturnAddress } from "@/lib/returnAddresses.functions";
import { oneLine, type ReturnAddress } from "@/lib/returnAddresses";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const EMPTY = { label: "", name: "", street1: "", street2: "", city: "", state: "", zip: "", phone: "", makeDefault: false };
const FIELDS = [
  ["label", "Address name (for example Home or Shop)", "off"], ["name", "Full name", "name"], ["street1", "Street address", "address-line1"],
  ["street2", "Apt, suite (optional)", "address-line2"], ["city", "City", "address-level2"], ["state", "State", "address-level1"],
  ["zip", "ZIP code", "postal-code"], ["phone", "Phone (optional)", "tel"],
] as const;

/**
 * The FROM / return address for one label. The seller picks a saved address, adds one, or changes the default before
 * generating the label; `ready` tells the caller whether a usable address exists. Nothing here buys postage.
 */
export function ReturnAddressPicker({ value, onChange, onReady }: { value: string | null | undefined; onChange: (id: string | null) => void; onReady?: (ready: boolean) => void }) {
  useTxLanguage();
  const list = useServerFn(listReturnAddresses), save = useServerFn(saveReturnAddress), change = useServerFn(changeReturnAddress);
  const [rows, setRows] = useState<ReturnAddress[] | null>(null);
  const [multiple, setMultiple] = useState(false);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (pick?: string | null) => {
    try {
      const r = await list({});
      setRows(r.addresses); setMultiple(r.multiple); setFailed(false);
      const chosen = r.addresses.find((a) => a.id === (pick ?? value)) ?? r.addresses.find((a) => a.isDefault) ?? r.addresses[0];
      onChange(chosen?.id ?? null);
      onReady?.(!!chosen);
      if (!r.addresses.length) setAdding(true);
    } catch { setFailed(true); onReady?.(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);
  useEffect(() => { void load(); }, [load]);

  async function submit() {
    setBusy(true);
    try {
      const r = await save({ data: { label: form.label.trim() || "Return address", name: form.name, street1: form.street1, ...(form.street2.trim() ? { street2: form.street2 } : {}), city: form.city, state: form.state, zip: form.zip, country: "US", ...(form.phone.trim() ? { phone: form.phone } : {}), makeDefault: form.makeDefault } });
      if (!r.ok) { toast.error(tx(r.error)); return; }
      toast.success(tx("Return address saved."));
      setAdding(false); setForm(EMPTY);
      await load(r.id);
    } catch { toast.error(tx("The address could not be saved. No change was made.")); } finally { setBusy(false); }
  }
  async function act(id: string, action: "default" | "remove") {
    setBusy(true);
    try {
      const r = await change({ data: { id, action } });
      if (!r.ok) toast.error(tx(r.error)); else await load(action === "remove" && value === id ? null : value);
    } catch { toast.error(tx("The address could not be saved. No change was made.")); } finally { setBusy(false); }
  }

  const selected = rows?.find((a) => a.id === (value ?? null)) ?? null;
  return (
    <div data-testid="return-address" className="mt-2 rounded-md border border-border bg-card p-2">
      <p className="flex items-center gap-1 text-[11px] font-bold"><MapPin className="h-3.5 w-3.5" /> {tx("Return address (FROM)")}</p>
      {failed && <p role="alert" className="mt-1 text-[11px] text-red-400">{tx("Your return addresses could not be loaded.")} <button type="button" className="underline" onClick={() => void load()}>{tx("Try again")}</button></p>}
      {!failed && rows === null && <p role="status" className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> {tx("Loading…")}</p>}
      {rows && rows.length === 0 && <p role="alert" className="mt-1 text-[11px] font-semibold text-amber-300">{tx("Add a return address before generating a label.")}</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-1 space-y-1">
          {rows.map((a) => {
            const on = (selected?.id ?? null) === a.id;
            return (
              <li key={a.id ?? "profile"} className={`rounded-md border px-2 py-1.5 ${on ? "border-primary bg-primary/10" : "border-border"}`}>
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" name="return-address" className="mt-0.5" checked={on} onChange={() => onChange(a.id)} />
                  <span className="min-w-0 text-[11px] leading-snug">
                    <span className="font-semibold">{a.source === "profile" ? tx("Profile address") : a.label}</span>
                    {a.isDefault && <span className="ml-1 rounded bg-primary/20 px-1 text-[9px] font-bold text-primary">{tx("Default")}</span>}
                    <span className="block break-words text-muted-foreground">{oneLine(a)}</span>
                  </span>
                </label>
                {a.id && (
                  <div className="mt-1 flex gap-3 pl-6 text-[10px]">
                    {!a.isDefault && <button type="button" disabled={busy} className="font-semibold text-primary disabled:opacity-50" onClick={() => void act(a.id!, "default")}>{tx("Make default")}</button>}
                    <button type="button" disabled={busy} className="font-semibold text-muted-foreground disabled:opacity-50" onClick={() => void act(a.id!, "remove")}>{tx("Remove")}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {rows && !adding && (multiple || rows.length === 0) && (
        <button type="button" className="mt-1.5 inline-flex min-h-9 items-center gap-1 text-[11px] font-bold text-primary" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> {tx("Add a return address")}</button>
      )}
      {rows && adding && (
        <div className="mt-2 space-y-1.5">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {FIELDS.map(([k, label, auto]) => (
              <input key={k} aria-label={tx(label)} placeholder={tx(label)} autoComplete={auto} value={form[k]} maxLength={k === "zip" ? 10 : 200}
                onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} className="min-h-9 rounded-md bg-input px-2 text-xs outline-hidden" />
            ))}
          </div>
          {multiple && <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={form.makeDefault} onChange={(e) => setForm((f) => ({ ...f, makeDefault: e.target.checked }))} /> {tx("Use as my default return address")}</label>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void submit()} className="min-h-9 flex-1 rounded-md bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">{busy ? tx("Saving…") : tx("Save address")}</button>
            {rows.length > 0 && <button type="button" disabled={busy} onClick={() => { setAdding(false); setForm(EMPTY); }} className="min-h-9 rounded-md border border-border px-3 text-xs font-semibold">{tx("Cancel")}</button>}
          </div>
        </div>
      )}
      <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground">{tx("Undeliverable packages come back to this address. It is printed on the label and kept with the shipment once the label is generated.")}</p>
    </div>
  );
}
