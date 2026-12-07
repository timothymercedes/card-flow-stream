// Server-only reads and writes of a seller's saved Live shipping settings.
// Always called with the signed-in seller's own client, so the database's owner-only rules apply.
import { fromLastShow, normalizeLiveShipping, resolveLiveShipping, type LiveShippingSettings, type LiveShippingState } from "./liveShippingSettings";

type Db = { from: (table: string) => any };

/** The saved-settings table is added only after the owner approves the database change. */
const notInstalled = (e: any) => e?.code === "PGRST205" || e?.code === "42P01" || e?.code === "PGRST204";

export async function loadLiveShipping(db: Db, sellerId: string): Promise<LiveShippingState> {
  const savedRes = await db.from("live_shipping_settings").select("preset,method,price_cents,weight_oz,version").eq("seller_id", sellerId).maybeSingle();
  if (savedRes.error && !notInstalled(savedRes.error)) throw new Error("Shipping settings could not be loaded.");
  const installed = !savedRes.error;
  const row = installed ? savedRes.data : null;
  const saved = row ? normalizeLiveShipping({ preset: row.preset, method: row.method, priceCents: row.price_cents, weightOz: Number(row.weight_oz) }) : null;
  let last: LiveShippingSettings | null = null;
  if (!saved) {
    const lastRes = await db.from("live_streams").select("shipping_price,shipping_method").eq("seller_id", sellerId)
      .not("shipping_method", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (lastRes.error) throw new Error("Shipping settings could not be loaded.");
    last = fromLastShow(lastRes.data);
  }
  return { installed, ...resolveLiveShipping(saved, last), version: saved && row ? Number(row.version) : null };
}

/** openShows = how many of the seller's shows that are open right now took the new shipping for their next sales. */
export type SaveLiveShippingResult = { ok: true; openShowsUpdated: boolean; openShows: number } | { ok: false; reason: "invalid" | "not_installed" };

/** Saves the settings for future sales. Existing orders and labels are never touched. */
export async function saveLiveShipping(db: Db, sellerId: string, input: unknown, opts: { applyToOpenShows: boolean }): Promise<SaveLiveShippingResult> {
  const s = normalizeLiveShipping(input as any);
  if (!s) return { ok: false, reason: "invalid" };
  const { error } = await db.from("live_shipping_settings").upsert(
    { seller_id: sellerId, preset: s.preset, method: s.method, price_cents: s.priceCents, weight_oz: s.weightOz }, { onConflict: "seller_id" });
  if (error) {
    if (notInstalled(error)) return { ok: false, reason: "not_installed" };
    throw new Error("Shipping settings could not be saved.");
  }
  let openShowsUpdated = false, openShows = 0;
  if (opts.applyToOpenShows) {
    // A show that is still open uses the new shipping for its next sales only.
    const upd = await db.from("live_streams").update({ shipping_price: s.priceCents / 100, shipping_method: s.method })
      .eq("seller_id", sellerId).is("ended_at", null).neq("status", "ended").select("id");
    openShowsUpdated = !upd.error;
    openShows = Array.isArray(upd.data) ? upd.data.length : 0;
  }
  return { ok: true, openShowsUpdated, openShows };
}
