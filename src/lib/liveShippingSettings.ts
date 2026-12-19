// Persistent Live auction shipping settings. Pure and client-safe.
// A Live seller sets shipping once; it is reused for every later sale and show until they change it.
import { SHIPPING_PRESETS, type ShippingPresetKey } from "./shippingPresets";
import { estimateParcelCents } from "./shippingRules";

export const LIVE_SHIP_PRESETS: ShippingPresetKey[] = ["stamp", "pwe", "bubble", "small_box"];
export const LIVE_SHIP_MAX_PRICE_CENTS = 50000;
export const LIVE_SHIP_MAX_WEIGHT_OZ = 1120;

export type LiveShippingSettings = { preset: ShippingPresetKey; method: string; priceCents: number; weightOz: number };
/** saved = the seller's own saved settings; last_show = carried over from their most recent show. */
export type LiveShippingSource = "saved" | "last_show";
export type LiveShippingState = { installed: boolean; source: LiveShippingSource | null; settings: LiveShippingSettings | null; version: number | null };

const isPreset = (v: unknown): v is ShippingPresetKey => typeof v === "string" && (LIVE_SHIP_PRESETS as string[]).includes(v);

/** Package type for a method label written by the Live room; a custom label falls back to the tracked mailer. */
export function presetFromMethod(method: string | null | undefined): ShippingPresetKey {
  const m = (method ?? "").trim().toLowerCase();
  return LIVE_SHIP_PRESETS.find((k) => SHIPPING_PRESETS[k].label.toLowerCase() === m) ?? (/\benvelope\b/.test(m) ? "stamp" : "bubble");
}

/** Returns clean settings, or null when any value is unusable. Never guesses a price. */
export function normalizeLiveShipping(raw: { preset?: unknown; method?: unknown; priceCents?: unknown; weightOz?: unknown } | null | undefined): LiveShippingSettings | null {
  if (!raw) return null;
  const method = typeof raw.method === "string" ? raw.method.trim() : "";
  const priceCents = Number(raw.priceCents);
  const weightOz = Number(raw.weightOz);
  if (!isPreset(raw.preset) || method.length < 1 || method.length > 80) return null;
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > LIVE_SHIP_MAX_PRICE_CENTS) return null;
  if (!Number.isFinite(weightOz) || weightOz <= 0 || weightOz > LIVE_SHIP_MAX_WEIGHT_OZ) return null;
  return { preset: raw.preset, method, priceCents, weightOz };
}

/** Settings carried over from the seller's most recent show that had shipping set. */
export function fromLastShow(show: { shipping_price?: number | string | null; shipping_method?: string | null } | null | undefined): LiveShippingSettings | null {
  if (!show?.shipping_method) return null;
  const preset = presetFromMethod(show.shipping_method);
  return normalizeLiveShipping({ preset, method: show.shipping_method, priceCents: Math.round(Number(show.shipping_price ?? 0) * 100), weightOz: SHIPPING_PRESETS[preset].weightOz });
}

/** Saved settings always win; otherwise the last show's shipping; otherwise nothing (the room behaves as before). */
export function resolveLiveShipping(saved: LiveShippingSettings | null, lastShow: LiveShippingSettings | null): { source: LiveShippingSource | null; settings: LiveShippingSettings | null } {
  if (saved) return { source: "saved", settings: saved };
  if (lastShow) return { source: "last_show", settings: lastShow };
  return { source: null, settings: null };
}

export const liveShippingKey = (s: LiveShippingSettings) => `${s.preset}|${s.method}|${s.priceCents}|${s.weightOz}`;

/**
 * The suggested Live shipping price for a package and weight. Envelopes start at their set price and add the
 * letter-mail step for each extra ounce; tracked mailers and boxes use the parcel estimate for their weight.
 * It is only a suggestion: the seller always decides the price buyers pay.
 */
export function recommendedLiveShipCents(preset: ShippingPresetKey, weightOz: number): number | null {
  if (!Number.isFinite(weightOz) || weightOz <= 0 || weightOz > LIVE_SHIP_MAX_WEIGHT_OZ) return null;
  const p = SHIPPING_PRESETS[preset];
  if (p.flatRate) return Math.round((p.flatPriceUsd ?? 0) * 100) + 29 * Math.max(0, Math.ceil(weightOz) - 1);
  return estimateParcelCents(weightOz);
}
