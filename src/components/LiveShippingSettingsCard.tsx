import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getMyLiveShippingSettings, saveMyLiveShippingSettings } from "@/lib/liveShippingSettings.functions";
import { LIVE_SHIP_PRESETS, normalizeLiveShipping } from "@/lib/liveShippingSettings";
import { SHIPPING_PRESETS, type ShippingPresetKey } from "@/lib/shippingPresets";

/** Seller Hub: review and update the shipping used for every Live sale. */
export function LiveShippingSettingsCard() {
  const load = useServerFn(getMyLiveShippingSettings);
  const save = useServerFn(saveMyLiveShippingSettings);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-live-shipping-settings"], queryFn: () => load() });
  const [preset, setPreset] = useState<ShippingPresetKey>("bubble");
  const [method, setMethod] = useState("");
  const [price, setPrice] = useState("");
  const [weight, setWeight] = useState("");

  useEffect(() => {
    const s = q.data?.settings;
    if (!s) return;
    setPreset(s.preset); setMethod(s.method); setPrice((s.priceCents / 100).toFixed(2)); setWeight(String(s.weightOz));
  }, [q.data]);

  const m = useMutation({
    mutationFn: (data: { preset: string; method: string; priceCents: number; weightOz: number }) => save({ data }),
    onSuccess: (r) => {
      if (r.ok) { toast.success("Live shipping saved. It applies to your next sales."); qc.invalidateQueries({ queryKey: ["my-live-shipping-settings"] }); }
      else toast.error(r.reason === "invalid" ? "Check the price, package and method." : "Saving here isn't switched on yet.");
    },
    onError: () => toast.error("Shipping settings could not be saved."),
  });

  if (q.isLoading) return <section className="mt-3 rounded-2xl bg-card p-3 text-xs text-muted-foreground ring-1 ring-border">Loading Live shipping…</section>;
  if (q.isError || !q.data) return <section className="mt-3 rounded-2xl bg-card p-3 text-xs text-destructive ring-1 ring-border">Live shipping settings could not be loaded.</section>;

  const { installed, source, settings, version } = q.data;
  const draft = normalizeLiveShipping({ preset, method, priceCents: Math.round((Number(price) || 0) * 100), weightOz: Number(weight) });
  const choosePreset = (k: ShippingPresetKey) => {
    const p = SHIPPING_PRESETS[k];
    setPreset(k); setMethod(p.label); setWeight(String(p.weightOz));
    if (p.flatRate && p.flatPriceUsd != null) setPrice(p.flatPriceUsd.toFixed(2));
  };
  const field = "mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none disabled:opacity-60";

  return (
    <section className="mt-3 rounded-2xl bg-card p-3 ring-1 ring-border" aria-labelledby="live-shipping-heading">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h2 id="live-shipping-heading" className="text-sm font-bold">Live auction shipping</h2>
          <p className="text-[11px] text-muted-foreground">
            Set once. Used for every Live sale and every future show until you change it.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold">
          {source === "saved" ? `Saved${version ? ` · v${version}` : ""}` : source === "last_show" ? "From your last show" : "Not set yet"}
        </span>
      </div>
      {!installed && (
        <p className="mt-2 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-500">
          {settings
            ? "This is the shipping from your last show. It carries over to your next show automatically. To change it, change it in your Live room."
            : "Set your shipping in your Live room once; it carries over to your next shows automatically."}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="block text-[11px] text-muted-foreground">
          Package
          <select value={preset} disabled={!installed} onChange={(e) => choosePreset(e.target.value as ShippingPresetKey)} className={field}>
            {LIVE_SHIP_PRESETS.map((k) => <option key={k} value={k}>{SHIPPING_PRESETS[k].label}</option>)}
          </select>
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Shipping price ($)
          <input type="number" min="0" step="0.01" value={price} disabled={!installed} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" className={field} />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Method shown to buyers
          <input value={method} disabled={!installed} onChange={(e) => setMethod(e.target.value)} maxLength={80} placeholder="e.g. Bubble Mailer (tracked)" className={field} />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Package weight (oz)
          <input type="number" min="0.1" step="0.1" value={weight} disabled={!installed} onChange={(e) => setWeight(e.target.value)} placeholder="4" className={field} />
        </label>
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Changes apply to new sales only; orders already placed and labels already printed keep the shipping they were sold with.
        Single cards still follow the card shipping rules. If a label costs more than the buyer paid because of the package you
        send (extra items, wrong weight, free or discounted shipping), the difference is your responsibility.
      </p>
      {installed && (
        <button type="button" disabled={!draft || m.isPending} onClick={() => draft && m.mutate(draft)}
          className="mt-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">
          {m.isPending ? "Saving…" : "Save Live shipping"}
        </button>
      )}
    </section>
  );
}
