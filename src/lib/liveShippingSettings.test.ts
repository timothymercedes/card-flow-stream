import { describe, expect, it } from "vitest";
import { fromLastShow, normalizeLiveShipping, presetFromMethod, recommendedLiveShipCents, resolveLiveShipping } from "./liveShippingSettings";
import { loadLiveShipping, saveLiveShipping } from "./liveShippingSettings.server";

const saved = { preset: "bubble" as const, method: "Bubble Mailer (tracked)", priceCents: 450, weightOz: 4 };

describe("persistent Live shipping settings", () => {
  it("saved settings always win over the last show; with neither, nothing is imposed", () => {
    const last = fromLastShow({ shipping_price: 0.99, shipping_method: "PWE (1 oz+)" });
    expect(resolveLiveShipping(saved, last)).toEqual({ source: "saved", settings: saved });
    expect(resolveLiveShipping(null, last)).toMatchObject({ source: "last_show", settings: { preset: "pwe", priceCents: 99 } });
    expect(resolveLiveShipping(null, null)).toEqual({ source: null, settings: null });
  });
  it("a show that never had shipping set carries nothing over (no reset to zero)", () => {
    expect(fromLastShow({ shipping_price: 0, shipping_method: null })).toBeNull();
    expect(fromLastShow(null)).toBeNull();
  });
  it("a custom method label keeps the seller's price and wording", () => {
    expect(presetFromMethod("My own label")).toBe("bubble");
    expect(fromLastShow({ shipping_price: "6.25", shipping_method: "My own label" })).toMatchObject({ method: "My own label", priceCents: 625 });
  });
  it("unusable values are refused, never guessed", () => {
    expect(normalizeLiveShipping({ ...saved, priceCents: -1 })).toBeNull();
    expect(normalizeLiveShipping({ ...saved, priceCents: 4.5 })).toBeNull();
    expect(normalizeLiveShipping({ ...saved, preset: "crate" })).toBeNull();
    expect(normalizeLiveShipping({ ...saved, method: "  " })).toBeNull();
    expect(normalizeLiveShipping({ ...saved, weightOz: 0 })).toBeNull();
    expect(normalizeLiveShipping({ ...saved, priceCents: 0 })).toMatchObject({ priceCents: 0 });
  });
});

describe("Live shipping price suggestion", () => {
  it("changes when the package changes", () => {
    expect(recommendedLiveShipCents("stamp", 1)).toBe(80); // the buyer charge under the card rule, not the stamp price
    expect(recommendedLiveShipCents("pwe", 1)).toBe(99);
    expect(recommendedLiveShipCents("bubble", 4)).toBe(475);
    expect(recommendedLiveShipCents("small_box", 10)).toBe(685);
  });
  it("changes when the weight changes", () => {
    expect(recommendedLiveShipCents("bubble", 8)).toBe(615);
    expect(recommendedLiveShipCents("small_box", 32)).toBe(1375);
    expect(recommendedLiveShipCents("pwe", 3)).toBe(157);
  });
  it("gives no suggestion for an unusable weight", () => {
    expect(recommendedLiveShipCents("bubble", 0)).toBeNull();
    expect(recommendedLiveShipCents("bubble", Number.NaN)).toBeNull();
  });
});

function fakeDb(opts: { settingsError?: any; settingsRow?: any; lastShow?: any }) {
  const calls: { table: string; op: string; payload?: any; filters: any[] }[] = [];
  const db = { from(table: string) {
    const call = { table, op: "select", payload: undefined as any, filters: [] as any[] };
    calls.push(call);
    const result = () => table === "live_shipping_settings"
      ? { data: call.op === "select" ? opts.settingsRow ?? null : null, error: opts.settingsError ?? null }
      : { data: call.op === "select" ? opts.lastShow ?? null : null, error: null };
    const b: any = {
      select: () => b, order: () => b, limit: () => b,
      eq: (k: string, v: unknown) => { call.filters.push(["eq", k, v]); return b; },
      not: (...a: unknown[]) => { call.filters.push(["not", ...a]); return b; },
      is: (...a: unknown[]) => { call.filters.push(["is", ...a]); return b; },
      neq: (...a: unknown[]) => { call.filters.push(["neq", ...a]); return b; },
      upsert: (p: any) => { call.op = "upsert"; call.payload = p; return Promise.resolve(result()); },
      update: (p: any) => { call.op = "update"; call.payload = p; return b; },
      maybeSingle: () => Promise.resolve(result()),
      then: (ok: any) => Promise.resolve(result()).then(ok),
    };
    return b;
  } };
  return { db, calls };
}

describe("loading and saving", () => {
  it("before the database change: shipping carries over from the seller's own last show", async () => {
    const { db, calls } = fakeDb({ settingsError: { code: "PGRST205" }, lastShow: { shipping_price: 4.5, shipping_method: "Bubble Mailer" } });
    const s = await loadLiveShipping(db, "seller-1");
    expect(s).toMatchObject({ installed: false, source: "last_show", settings: { priceCents: 450, method: "Bubble Mailer" } });
    expect(calls.every((c) => c.filters.some((f) => f[0] === "eq" && f[1] === "seller_id" && f[2] === "seller-1"))).toBe(true);
  });
  it("after: saved settings are used and the last show is not consulted", async () => {
    const { db, calls } = fakeDb({ settingsRow: { preset: "small_box", method: "Small Box", price_cents: 895, weight_oz: "12", version: 2 }, lastShow: { shipping_price: 1, shipping_method: "x" } });
    expect(await loadLiveShipping(db, "seller-1")).toMatchObject({ installed: true, source: "saved", version: 2, settings: { preset: "small_box", priceCents: 895, weightOz: 12 } });
    expect(calls.map((c) => c.table)).toEqual(["live_shipping_settings"]);
  });
  it("any other read failure is reported, not hidden", async () => {
    await expect(loadLiveShipping(fakeDb({ settingsError: { code: "42501" } }).db, "s")).rejects.toThrow("could not be loaded");
  });
  it("saving writes only the caller's row and only shows that are still open; orders are never written", async () => {
    const { db, calls } = fakeDb({});
    expect(await saveLiveShipping(db, "seller-1", saved, { applyToOpenShows: true })).toEqual({ ok: true, openShowsUpdated: true, openShows: 0 });
    expect(calls[0]).toMatchObject({ table: "live_shipping_settings", op: "upsert", payload: { seller_id: "seller-1", price_cents: 450 } });
    expect(calls[1]).toMatchObject({ table: "live_streams", op: "update", payload: { shipping_price: 4.5, shipping_method: "Bubble Mailer (tracked)" } });
    expect(calls[1]!.filters).toEqual([["eq", "seller_id", "seller-1"], ["is", "ended_at", null], ["neq", "status", "ended"]]);
    expect(calls.some((c) => c.table === "orders")).toBe(false);
  });
  it("invalid input writes nothing; a database without the table says so instead of pretending to save", async () => {
    const bad = fakeDb({});
    expect(await saveLiveShipping(bad.db, "s", { ...saved, priceCents: -5 }, { applyToOpenShows: true })).toEqual({ ok: false, reason: "invalid" });
    expect(bad.calls).toHaveLength(0);
    const missing = fakeDb({ settingsError: { code: "PGRST205" } });
    expect(await saveLiveShipping(missing.db, "s", saved, { applyToOpenShows: true })).toEqual({ ok: false, reason: "not_installed" });
    expect(missing.calls).toHaveLength(1);
  });
});
