/**
 * One-tap package choice while live: Envelope, Small, Medium, Large, Oversized, plus the seller's saved profiles.
 * It only sets the show's shipping for the next sales; the seller still sees and can change the price. Nothing here
 * needs a weight, a size or prepared inventory, and it never interrupts the broadcast.
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { getMyShippingProfiles } from "@/lib/shippingProfiles.functions";
import { recommendedLiveShipCents } from "@/lib/liveShippingSettings";
import type { ShippingPresetKey } from "@/lib/shippingPresets";
import { NONMACHINABLE_SURCHARGE_CENTS, STIFF_ENVELOPE_METHOD } from "@/lib/shippingRules";
import { PACKAGE_KEYS, PACKAGE_PRESETS, enforcePackage, profileParcel, type PackageKey, type ShippingProfile, type ShipContext } from "@/lib/smartShipping";

export type LivePackagePick = { method: string; priceCents: number; legacy: ShippingPresetKey; packageKey: PackageKey; note: string | null };
const LEGACY: Record<PackageKey, ShippingPresetKey> = { envelope: "stamp", small: "bubble", medium: "small_box", large: "small_box", oversized: "small_box" };
const ICON: Record<PackageKey, string> = { envelope: "✉️", small: "📦", medium: "📦", large: "📦", oversized: "🚚" };
const SHORT: Record<PackageKey, string> = { envelope: "Envelope", small: "Small", medium: "Medium", large: "Large", oversized: "Oversized" };

export function packagePick(key: PackageKey, startValueCents: number, onlyRawCards = false, stiff = false): LivePackagePick {
  // A letter envelope is offered only when the opening price is under $20; the final price can still move it to tracked.
  const used = enforcePackage(key, { valueCents: startValueCents, onlyRawCards });
  const p = PACKAGE_PRESETS[used.key];
  const priceCents = recommendedLiveShipCents(LEGACY[used.key], p.parcel.weightOz) ?? 0;
  // A stiff envelope is still a letter: USPS sorts it by hand and adds its surcharge, which the buyer sees before bidding.
  if (stiff && used.key === "envelope") return { method: STIFF_ENVELOPE_METHOD, priceCents: priceCents + NONMACHINABLE_SURCHARGE_CENTS, legacy: LEGACY.envelope, packageKey: "envelope", note: `Stiff envelope: USPS adds $${(NONMACHINABLE_SURCHARGE_CENTS / 100).toFixed(2)}, paid by the buyer.` };
  return { method: p.label, priceCents, legacy: LEGACY[used.key], packageKey: used.key, note: used.reason };
}
export function profilePick(profile: ShippingProfile, context: ShipContext = { valueCents: 2000, onlyRawCards: false }): LivePackagePick | null {
  // An account-wide default cannot prove the next item is an eligible raw card.
  // Refuse rather than silently keep an envelope profile price on a larger package.
  if (enforcePackage(profile.packageKey, { ...context, weightOz: profileParcel(profile).weightOz }).changed) return null;
  const parcel = profileParcel(profile);
  const priceCents = profile.pricing === "free" ? 0 : profile.pricing === "flat" ? profile.flatCents : recommendedLiveShipCents(LEGACY[profile.packageKey], parcel.weightOz);
  if (priceCents == null) return null;
  return { method: profile.name, priceCents, legacy: LEGACY[profile.packageKey], packageKey: profile.packageKey, note: profile.pricing === "free" ? "Free shipping — you pay the postage." : null };
}

export function LivePackagePicker({ method, startValueCents, onPick, onlyRawCards = false, dark = false }: { method: string; startValueCents: number; onPick: (p: LivePackagePick) => void; onlyRawCards?: boolean; dark?: boolean }) {
  useTxLanguage();
  const load = useServerFn(getMyShippingProfiles);
  const [profiles, setProfiles] = useState<ShippingProfile[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { let off = false; load().then((s) => { if (!off) setProfiles(s.profiles); }, () => undefined); return () => { off = true; }; }, [load]);
  const pick = (p: LivePackagePick | null) => { if (!p) { setNote("This profile does not meet the next item’s shipping requirements. Choose a tracked package."); return; } setNote(p.note); onPick(p); };
  const chip = (active: boolean) => `inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold ${active ? "bg-primary text-primary-foreground" : dark ? "bg-background/80 text-white/90" : "bg-muted text-foreground"}`;
  return (
    <div data-testid="live-package-picker" className="basis-full">
      <div role="group" aria-label={tx("Package for the next sale")} className="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {PACKAGE_KEYS.map((k) => (
          <button key={k} type="button" data-testid={`live-package-${k}`} title={`${tx(PACKAGE_PRESETS[k].holds)} · ${tx(PACKAGE_PRESETS[k].services)}`} aria-pressed={method === PACKAGE_PRESETS[k].label} onClick={() => pick(packagePick(k, startValueCents, onlyRawCards))} className={chip(method === PACKAGE_PRESETS[k].label)}>
            <span aria-hidden>{ICON[k]}</span>{tx(SHORT[k])}
          </button>
        ))}
        {onlyRawCards && (
          <button type="button" data-testid="live-package-stiff" title={tx("A packed envelope that will not bend. USPS sorts it by hand and charges more; the buyer sees the price before bidding.")} aria-pressed={method === STIFF_ENVELOPE_METHOD} onClick={() => pick(packagePick("envelope", startValueCents, onlyRawCards, true))} className={chip(method === STIFF_ENVELOPE_METHOD)}>
            <span aria-hidden>✉️</span>{tx("Stiff envelope")}
          </button>
        )}
        {profiles.map((p) => (
          <button key={p.id} type="button" data-testid="live-package-profile" title={p.description || tx(PACKAGE_PRESETS[p.packageKey].label)} aria-pressed={method === p.name} onClick={() => pick(profilePick(p, { valueCents: startValueCents, onlyRawCards }))} className={chip(method === p.name)}>
            <span aria-hidden>⭐</span>{p.name}
          </button>
        ))}
      </div>
      {note && <p role="status" className={`mt-0.5 text-[10px] ${dark ? "text-amber-200" : "text-amber-500"}`}>{tx(note)}</p>}
    </div>
  );
}
