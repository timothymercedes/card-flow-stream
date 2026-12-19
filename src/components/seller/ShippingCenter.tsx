/**
 * Shipping Center (Seller Hub): the package presets every seller has, and the seller's own saved shipping profiles.
 * A profile is created, edited, duplicated, deleted and assigned here. Each control saves through the server and is
 * read back; while the saved-profile storage is not switched on, the seller is told so and no control pretends to save.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Pencil, Plus, Radio, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { getMyShippingProfiles, saveMyShippingProfiles } from "@/lib/shippingProfiles.functions";
import { saveMyLiveShippingSettings } from "@/lib/liveShippingSettings.functions";
import { MARKET_DEPARTMENTS } from "@/lib/marketplaceDepartments";
import { profilePick } from "@/components/live/LivePackagePicker";
import { MAX_HANDLING_DAYS, PACKAGE_KEYS, PACKAGE_PRESETS, PROFILE_CARRIERS, PROFILE_LIMIT, duplicateProfile, normalizeProfile, profileParcel, type PackageKey, type ProfileAssignments, type ProfilePricing, type ShippingProfile } from "@/lib/smartShipping";

type Draft = { id: string; name: string; description: string; packageKey: PackageKey; weightOz: string; lengthIn: string; widthIn: string; heightIn: string; pricing: ProfilePricing; flat: string; additional: string; freeOver: string; promoPercent: string; promoLabel: string; promoEndsAt: string; combine: boolean; expedited: boolean; handlingDays: number; carriers: string[]; international: boolean };
const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));
const toCents = (v: string) => (v.trim() === "" ? null : Math.round(Number(v) * 100));
const blank = (): Draft => ({ id: crypto.randomUUID(), name: "", description: "", packageKey: "small", weightOz: "", lengthIn: "", widthIn: "", heightIn: "", pricing: "calculated", flat: "", additional: "", freeOver: "", promoPercent: "", promoLabel: "", promoEndsAt: "", combine: true, expedited: true, handlingDays: 2, carriers: [], international: false });
const toDraft = (p: ShippingProfile): Draft => ({ id: p.id, name: p.name, description: p.description, packageKey: p.packageKey, weightOz: p.weightOz?.toString() ?? "", lengthIn: p.lengthIn?.toString() ?? "", widthIn: p.widthIn?.toString() ?? "", heightIn: p.heightIn?.toString() ?? "", pricing: p.pricing, flat: money(p.flatCents), additional: money(p.additionalItemCents), freeOver: money(p.freeOverCents), promoPercent: p.promoPercent?.toString() ?? "", promoLabel: p.promoLabel ?? "", promoEndsAt: p.promoEndsAt ? p.promoEndsAt.slice(0, 10) : "", combine: p.combine, expedited: p.expedited, handlingDays: p.handlingDays, carriers: p.carriers, international: p.international });
const fromDraft = (d: Draft) => normalizeProfile({ id: d.id, name: d.name, description: d.description, packageKey: d.packageKey, weightOz: d.weightOz, lengthIn: d.lengthIn, widthIn: d.widthIn, heightIn: d.heightIn, pricing: d.pricing, flatCents: toCents(d.flat), additionalItemCents: toCents(d.additional), freeOverCents: toCents(d.freeOver), promoPercent: d.promoPercent === "" ? null : Number(d.promoPercent), promoLabel: d.promoLabel, promoEndsAt: d.promoEndsAt ? `${d.promoEndsAt}T23:59:59Z` : null, combine: d.combine, expedited: d.expedited, handlingDays: d.handlingDays, carriers: d.carriers, international: d.international });

const field = "mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm outline-hidden";
function summary(p: ShippingProfile): string {
  const price = p.pricing === "free" ? tx("Free shipping (you pay the postage)") : p.pricing === "flat" ? (p.additionalItemCents != null ? tx("{{flat}} flat + {{extra}} per extra item", { flat: `$${money(p.flatCents)}`, extra: `$${money(p.additionalItemCents)}` }) : tx("{{flat}} flat", { flat: `$${money(p.flatCents)}` })) : tx("Carrier rate");
  const extras = [p.freeOverCents != null ? tx("free over {{amount}}", { amount: `$${money(p.freeOverCents)}` }) : null, p.promoPercent ? tx("{{percent}}% off promotion", { percent: p.promoPercent }) : null, p.combine ? tx("combines") : tx("ships alone"), tx("{{days}}-day handling", { days: p.handlingDays })].filter(Boolean).join(" · ");
  return `${tx(PACKAGE_PRESETS[p.packageKey].label)} · ${price} · ${extras}`;
}

export function ShippingCenter() {
  useTxLanguage();
  const load = useServerFn(getMyShippingProfiles), save = useServerFn(saveMyShippingProfiles), saveLive = useServerFn(saveMyLiveShippingSettings);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-shipping-profiles"], queryFn: () => load() });
  const [draft, setDraft] = useState<Draft | null>(null);
  const profiles = q.data?.profiles ?? [], assignments: ProfileAssignments = q.data?.assignments ?? { storeDefault: null, categories: {} };
  const write = useMutation({
    mutationFn: (next: { profiles: ShippingProfile[]; assignments: ProfileAssignments }) => save({ data: { profiles: next.profiles as unknown as Record<string, unknown>[], assignments: next.assignments as unknown as Record<string, unknown> } }),
    onSuccess: (r) => {
      if (r.ok) { toast.success(tx("Shipping profiles saved.")); setDraft(null); void qc.invalidateQueries({ queryKey: ["my-shipping-profiles"] }); }
      else toast.error(r.reason === "not_installed" ? tx("Saved profiles are not switched on yet. Nothing was saved.") : r.reason === "too_many" ? tx("You can keep up to {{count}} profiles.", { count: PROFILE_LIMIT }) : tx("Check the name, price and package of this profile."));
    },
    onError: () => toast.error(tx("Shipping profiles could not be saved. Nothing was changed.")),
  });
  const useLive = useMutation({
    mutationFn: async (p: ShippingProfile) => {
      const pick = profilePick(p);
      if (!pick) throw new Error(tx("This profile needs an eligible item. Choose it inside the Live room instead."));
      return saveLive({ data: { preset: pick.legacy, method: pick.method, priceCents: pick.priceCents, weightOz: profileParcel(p).weightOz } });
    },
    onSuccess: (r) => { if (r.ok) { toast.success(tx("Your Live shows now use this profile for their next sales.")); void qc.invalidateQueries({ queryKey: ["my-live-shipping-settings"] }); } else toast.error(tx("This profile could not be used for Live shows.")); },
    onError: (e) => toast.error(e instanceof Error ? e.message : tx("This profile could not be used for Live shows.")),
  });
  const saveDraft = () => {
    if (!draft) return;
    const p = fromDraft(draft);
    if (!p) { toast.error(draft.pricing === "flat" && draft.flat.trim() === "" ? tx("Enter your flat shipping price.") : tx("Give the profile a name and check its values.")); return; }
    const exists = profiles.some((x) => x.id === p.id);
    write.mutate({ profiles: exists ? profiles.map((x) => (x.id === p.id ? p : x)) : [...profiles, p], assignments });
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const installed = q.data?.installed === true;

  return (
    <section data-testid="shipping-center" className="space-y-3">
      <div className="pb-panel p-4">
        <h2 className="font-bold text-primary">{tx("Shipping Center")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Pick a package in one tap while you sell, or save your own profiles and reuse them. Tracking, insurance, signature and the $20 envelope limit always apply, whatever a profile says.")}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {PACKAGE_KEYS.map((k) => { const p = PACKAGE_PRESETS[k]; return (
            <div key={k} className="rounded-xl border border-border bg-card p-3">
              <p className="flex items-center justify-between gap-2 text-sm font-bold">{tx(p.label)}<span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.tracked ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-300"}`}>{p.tracked ? tx("Tracked") : tx("No tracking")}</span></p>
              <p className="mt-1 text-[11px] text-muted-foreground">{tx(p.holds)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{tx("Up to {{weight}}", { weight: p.maxWeightOz >= 16 ? `${p.maxWeightOz / 16} lb` : `${p.maxWeightOz} oz` })} · {tx(p.services)}</p>
            </div>
          ); })}
        </div>
      </div>

      <div className="pb-panel p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{tx("My shipping profiles")}</h3>
          {installed && !draft && profiles.length < PROFILE_LIMIT && <button type="button" data-testid="profile-new" onClick={() => setDraft(blank())} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"><Plus className="h-4 w-4" /> {tx("New profile")}</button>}
        </div>
        {q.isLoading && <p className="mt-2 text-xs text-muted-foreground">{tx("Loading…")}</p>}
        {q.isError && <p role="alert" className="mt-2 text-xs text-red-400">{tx("Your profiles could not be loaded.")} <button type="button" className="underline" onClick={() => q.refetch()}>{tx("Try again")}</button></p>}
        {q.data && !installed && <p data-testid="profiles-not-installed" className="mt-2 rounded-lg bg-muted p-3 text-xs text-muted-foreground">{tx("Saving your own profiles switches on with the next approved release. Until then the package presets above work in your Live shows and on your orders, and your Live shipping below stays saved.")}</p>}
        {installed && profiles.length === 0 && !draft && <p className="mt-2 text-xs text-muted-foreground">{tx("No profiles yet. Create one to reuse a package, price and promotion on products, categories and Live shows.")}</p>}
        <ul className="mt-2 space-y-2">
          {profiles.map((p) => (
            <li key={p.id} data-testid="profile-row" className="rounded-xl border border-border bg-card p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{p.name}{assignments.storeDefault === p.id && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{tx("Store default")}</span>}</p>
                  {p.description && <p className="text-[11px] text-muted-foreground">{p.description}</p>}
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{summary(p)}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label={tx("Edit {{name}}", { name: p.name })} onClick={() => setDraft(toDraft(p))} className="grid h-9 w-9 place-items-center rounded-lg bg-muted"><Pencil className="h-4 w-4" /></button>
                  <button type="button" aria-label={tx("Duplicate {{name}}", { name: p.name })} disabled={profiles.length >= PROFILE_LIMIT || write.isPending} onClick={() => write.mutate({ profiles: [...profiles, duplicateProfile(p, crypto.randomUUID(), profiles.map((x) => x.name))], assignments })} className="grid h-9 w-9 place-items-center rounded-lg bg-muted disabled:opacity-40"><Copy className="h-4 w-4" /></button>
                  <button type="button" aria-label={tx("Delete {{name}}", { name: p.name })} disabled={write.isPending} onClick={() => { if (window.confirm(tx("Delete the profile “{{name}}”? Orders already placed keep their shipping.", { name: p.name }))) write.mutate({ profiles: profiles.filter((x) => x.id !== p.id), assignments }); }} className="grid h-9 w-9 place-items-center rounded-lg bg-muted text-red-400 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={write.isPending} onClick={() => write.mutate({ profiles, assignments: { ...assignments, storeDefault: assignments.storeDefault === p.id ? null : p.id } })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-bold"><Star className="h-3.5 w-3.5" /> {assignments.storeDefault === p.id ? tx("Remove as store default") : tx("Make store default")}</button>
                <button type="button" disabled={useLive.isPending} onClick={() => useLive.mutate(p)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-bold"><Radio className="h-3.5 w-3.5" /> {tx("Use in my Live shows")}</button>
                <label className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-bold">{tx("Category")}
                  <select aria-label={tx("Category for {{name}}", { name: p.name })} value={Object.entries(assignments.categories).find(([, id]) => id === p.id)?.[0] ?? ""} disabled={write.isPending}
                    onChange={(e) => { const cats = Object.fromEntries(Object.entries(assignments.categories).filter(([, id]) => id !== p.id)); if (e.target.value) cats[e.target.value] = p.id; write.mutate({ profiles, assignments: { ...assignments, categories: cats } }); }} className="rounded-md bg-input px-1.5 py-1 text-[11px]">
                    <option value="">{tx("None")}</option>
                    {MARKET_DEPARTMENTS.map((d) => <option key={d.value} value={d.value}>{tx(d.label)}</option>)}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ul>

        {draft && (
          <form data-testid="profile-editor" onSubmit={(e) => { e.preventDefault(); saveDraft(); }} className="mt-3 space-y-3 rounded-xl border border-primary/40 bg-card p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs">{tx("Profile name")}<input required maxLength={60} value={draft.name} onChange={(e) => set("name", e.target.value)} className={field} /></label>
              <label className="block text-xs">{tx("Package")}<select value={draft.packageKey} onChange={(e) => set("packageKey", e.target.value as PackageKey)} className={field}>{PACKAGE_KEYS.map((k) => <option key={k} value={k}>{tx(PACKAGE_PRESETS[k].label)}</option>)}</select></label>
              <label className="block text-xs sm:col-span-2">{tx("Description (optional)")}<input maxLength={200} value={draft.description} onChange={(e) => set("description", e.target.value)} className={field} /></label>
            </div>
            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <legend className="mb-1 text-xs font-bold">{tx("Packed size (optional — the package's usual size is used when empty)")}</legend>
              {([["weightOz", tx("Weight (oz)")], ["lengthIn", tx("Length (in)")], ["widthIn", tx("Width (in)")], ["heightIn", tx("Height (in)")]] as const).map(([k, l]) => <label key={k} className="block text-[11px]">{l}<input inputMode="decimal" value={draft[k]} onChange={(e) => set(k, e.target.value)} className={field} /></label>)}
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-xs font-bold">{tx("What the buyer pays")}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {([["calculated", tx("Carrier rate"), tx("The real rate for this package.")], ["flat", tx("My flat price"), tx("Your own price. You cover any shortfall.")], ["free", tx("Free shipping"), tx("You pay the postage.")]] as const).map(([v, l, h]) => (
                  <label key={v} className={`cursor-pointer rounded-lg border p-2 text-xs ${draft.pricing === v ? "border-primary bg-primary/10" : "border-border"}`}><input type="radio" name="pricing" className="mr-1.5 accent-primary" checked={draft.pricing === v} onChange={() => set("pricing", v)} /><span className="font-bold">{l}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{h}</span></label>
                ))}
              </div>
            </fieldset>
            {draft.pricing === "flat" && <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">{tx("Flat price ($)")}<input required inputMode="decimal" value={draft.flat} onChange={(e) => set("flat", e.target.value)} className={field} /></label>
              <label className="block text-xs">{tx("Each additional item ($)")}<input inputMode="decimal" placeholder="0.00" value={draft.additional} onChange={(e) => set("additional", e.target.value)} className={field} /></label>
            </div>}
            {draft.pricing !== "free" && <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs">{tx("Free shipping when the buyer spends ($)")}<input inputMode="decimal" placeholder={tx("No threshold")} value={draft.freeOver} onChange={(e) => set("freeOver", e.target.value)} className={field} /></label>
              <label className="block text-xs">{tx("Promotion: % off shipping")}<input inputMode="numeric" placeholder={tx("No promotion")} value={draft.promoPercent} onChange={(e) => set("promoPercent", e.target.value)} className={field} /></label>
              {draft.promoPercent !== "" && <><label className="block text-xs">{tx("Promotion name")}<input maxLength={40} value={draft.promoLabel} onChange={(e) => set("promoLabel", e.target.value)} className={field} /></label>
              <label className="block text-xs">{tx("Promotion ends (optional)")}<input type="date" value={draft.promoEndsAt} onChange={(e) => set("promoEndsAt", e.target.value)} className={field} /></label></>}
            </div>}
            <p className="rounded-lg bg-muted p-2 text-[11px] text-muted-foreground">{tx("Free shipping, a spending threshold and a promotion are paid by you, never by the buyer or PullBid Live. On Marketplace and PB Store listings the listing's own shipping choice sets the price, and this profile takes its free shipping, threshold or promotion off it when every item in the buyer's package follows this profile. In Live shows the profile sets the show's shipping.")}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.combine} onChange={(e) => set("combine", e.target.checked)} /> {tx("Combine with the buyer's other purchases from me")}</label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.expedited} onChange={(e) => set("expedited", e.target.checked)} /> {tx("Let buyers pay for faster shipping")}</label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.international} onChange={(e) => set("international", e.target.checked)} /> {tx("Ship outside the United States")}</label>
              <label className="flex items-center gap-2 text-xs">{tx("Handling time")}<select value={draft.handlingDays} onChange={(e) => set("handlingDays", Number(e.target.value))} className="rounded-md bg-input px-2 py-1">{Array.from({ length: MAX_HANDLING_DAYS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n > 1 ? tx("{{count}} business days", { count: n }) : tx("1 business day")}</option>)}</select></label>
            </div>
            <fieldset className="flex flex-wrap items-center gap-3 text-xs"><legend className="mb-1 font-bold">{tx("Preferred carriers (none = cheapest eligible)")}</legend>
              {PROFILE_CARRIERS.map((c) => <label key={c} className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.carriers.includes(c)} onChange={(e) => set("carriers", e.target.checked ? [...draft.carriers, c] : draft.carriers.filter((x) => x !== c))} /> {c}</label>)}
            </fieldset>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraft(null)} className="min-h-11 flex-1 rounded-lg border border-border text-sm font-bold">{tx("Cancel")}</button>
              <button type="submit" data-testid="profile-save" disabled={write.isPending} className="min-h-11 flex-1 rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{write.isPending ? tx("Saving…") : tx("Save profile")}</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
