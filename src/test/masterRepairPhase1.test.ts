import { describe, expect, it, vi } from "vitest";
import { shouldTakeAutoBackup } from "@/lib/saleEvidence";
import { captchaGate, captchaServerVerdict } from "@/lib/captchaGate";
import { normalizeAuthEmail } from "@/lib/authFlow";
import { mustOpenResetForm, parseRecoveryLink, resolveResetState } from "@/lib/recoveryLink";
import { changedFields, pbStorePatch, PB_STORE_OTHER_STAFF } from "@/lib/pbStore";
import { applyPbStoreChange } from "@/lib/pbStoreManage.server";

describe("automatic backup photo at the end of a live auction round", () => {
  const base = { remainingMs: 1500, alreadyTaken: false, bidderId: "buyer-1", currentBid: 12 };
  it("is taken in the last 2 seconds once a bid is accepted", () => {
    expect(shouldTakeAutoBackup(base)).toBe(true);
  });
  it("is not taken when nobody has bid", () => {
    expect(shouldTakeAutoBackup({ ...base, bidderId: null })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, bidderId: undefined, currentBid: 5 })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, currentBid: 0 })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, currentBid: null })).toBe(false);
  });
  it("keeps the existing timing: once per round, only inside the final 2 seconds", () => {
    expect(shouldTakeAutoBackup({ ...base, alreadyTaken: true })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, remainingMs: 2001 })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, remainingMs: 0 })).toBe(false);
    expect(shouldTakeAutoBackup({ ...base, remainingMs: 2000, currentBid: "3.50" })).toBe(true);
  });
});

describe("sign-in security check never opens on a failure", () => {
  it("holds the form while the check runs and blocks it when the check fails", () => {
    expect(captchaGate({ previewHost: false, status: "loading", hasToken: false })).toBe("wait");
    expect(captchaGate({ previewHost: false, status: "failed", hasToken: false })).toBe("blocked");
    expect(captchaGate({ previewHost: false, status: "failed", hasToken: true })).toBe("blocked");
    expect(captchaGate({ previewHost: false, status: "verified", hasToken: false })).toBe("wait");
    expect(captchaGate({ previewHost: false, status: "verified", hasToken: true })).toBe("ready");
  });
  it("skips only where no check exists", () => {
    expect(captchaGate({ previewHost: true, status: "loading", hasToken: false })).toBe("skip");
    expect(captchaGate({ previewHost: false, status: "not_configured", hasToken: false })).toBe("skip");
  });
  it("treats an unreachable or failed server check as a retry, not a pass", () => {
    expect(captchaServerVerdict(null)).toBe("retry");
    expect(captchaServerVerdict({ success: false, error: "timeout-or-duplicate" })).toBe("retry");
    expect(captchaServerVerdict({ success: false })).toBe("retry");
    expect(captchaServerVerdict({ success: true })).toBe("pass");
    expect(captchaServerVerdict({ success: false, error: "turnstile_not_configured" })).toBe("pass");
  });
});

describe("password reset", () => {
  it("trims and lowercases the email before the request", () => {
    expect(normalizeAuthEmail("  Collector@Example.COM \n")).toBe("collector@example.com");
    expect(normalizeAuthEmail("   ")).toBe("");
  });
  it("recognises a reset link, an expired link and a plain visit", () => {
    expect(parseRecoveryLink("#access_token=abc&type=recovery", "")).toEqual({ kind: "recovery", accessToken: "abc" });
    expect(parseRecoveryLink("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", "")).toEqual({ kind: "error", reason: "expired" });
    expect(parseRecoveryLink("", "?error=access_denied&error_code=bad_jwt")).toEqual({ kind: "error", reason: "invalid" });
    expect(parseRecoveryLink("#type=recovery", "")).toEqual({ kind: "none" });
    expect(parseRecoveryLink("", "")).toEqual({ kind: "none" });
  });
  it("opens the new-password form only for a proven reset", () => {
    const link = { kind: "recovery", accessToken: "abc" } as const;
    expect(resolveResetState({ link, recoveryEvent: false, sessionToken: "abc", settled: false })).toBe("ready");
    expect(resolveResetState({ link: { kind: "none" }, recoveryEvent: true, sessionToken: null, settled: false })).toBe("ready");
    // Signed in already, opened the page directly or with a forged link: no form.
    expect(resolveResetState({ link: { kind: "none" }, recoveryEvent: false, sessionToken: "other", settled: true })).toBe("invalid");
    expect(resolveResetState({ link, recoveryEvent: false, sessionToken: "other", settled: true })).toBe("expired");
  });
  it("takes a recovery link that opened on another page to the reset form, and nobody else", () => {
    const link = { kind: "recovery", accessToken: "abc" } as const;
    expect(mustOpenResetForm({ pathname: "/", link, sessionToken: "abc" })).toBe(true);
    expect(mustOpenResetForm({ pathname: "/marketplace", link, sessionToken: "abc" })).toBe(true);
    // Already on the form, the link's session not active (expired, used, forged), or no link at all.
    expect(mustOpenResetForm({ pathname: "/reset-password", link, sessionToken: "abc" })).toBe(false);
    expect(mustOpenResetForm({ pathname: "/", link, sessionToken: null })).toBe(false);
    expect(mustOpenResetForm({ pathname: "/", link, sessionToken: "other" })).toBe(false);
    expect(mustOpenResetForm({ pathname: "/", link: { kind: "none" }, sessionToken: "abc" })).toBe(false);
    expect(mustOpenResetForm({ pathname: "/", link: { kind: "error", reason: "expired" }, sessionToken: "abc" })).toBe(false);
  });
  it("waits, then offers a new link when the link is expired or missing", () => {
    const link = { kind: "recovery", accessToken: "abc" } as const;
    expect(resolveResetState({ link, recoveryEvent: false, sessionToken: null, settled: false })).toBe("checking");
    expect(resolveResetState({ link, recoveryEvent: false, sessionToken: null, settled: true })).toBe("expired");
    expect(resolveResetState({ link: { kind: "error", reason: "expired" }, recoveryEvent: false, sessionToken: null, settled: false })).toBe("expired");
    expect(resolveResetState({ link: { kind: "none" }, recoveryEvent: false, sessionToken: null, settled: true })).toBe("invalid");
  });
});

const photos = ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"];
const input = { title: "Booster Box", description: "Sealed booster box, new.", category: "sealed" as const, condition: "NM" as const, price: 129.99, quantity: 5, shippingPrice: 4, photos };
const before = { id: "p1", seller_id: "staff-1", channel: "pb_store", quantity: 8, sold_count: 3, visibility: "public", closed_at: null, product_details: { condition: "NM", photos: ["x", "y"], note: "keep" } };

describe("PB Store product management", () => {
  it("edits only product fields and keeps the price mirrors in step", () => {
    const patch = pbStorePatch(before, { kind: "edit", input }, "staff-1");
    expect(patch).toMatchObject({ title: "Booster Box", price: 129.99, buy_now_price: 129.99, quantity: 5, shipping_price: 4, image_url: photos[0], back_image_url: photos[1] });
    expect(patch["product_details"]).toEqual({ condition: "NM", photos, note: "keep" });
    for (const k of ["seller_id", "channel", "sold_count", "listing_type", "is_auction", "accepts_offers", "visibility"]) expect(patch).not.toHaveProperty(k);
  });
  it("requires 2–10 photos and never drops stock below what is sold", () => {
    expect(() => pbStorePatch(before, { kind: "edit", input: { ...input, photos: [photos[0]!] } }, "staff-1")).toThrow();
    expect(() => pbStorePatch(before, { kind: "edit", input: { ...input, photos: Array.from({ length: 11 }, (_, i) => `https://cdn.example/${i}.jpg`) } }, "staff-1")).toThrow();
    expect(() => pbStorePatch(before, { kind: "edit", input: { ...input, quantity: 2 } }, "staff-1")).toThrow(/already sold/);
  });
  it("archives by hiding, never deleting, and restores cleanly", () => {
    const now = new Date("2026-12-06T16:00:00Z");
    const archived = pbStorePatch(before, { kind: "archive" }, "staff-1", now);
    expect(archived).toEqual({ visibility: "private", product_details: { ...before.product_details, archived_at: now.toISOString(), archived_by: "staff-1" } });
    const restored = pbStorePatch({ ...before, visibility: "private", product_details: archived["product_details"] }, { kind: "restore" }, "staff-1");
    expect(restored).toEqual({ visibility: "public", product_details: before.product_details });
  });
  it("refuses other channels, other staff accounts and closed products", () => {
    expect(() => pbStorePatch({ ...before, channel: "marketplace" }, { kind: "archive" }, "staff-1")).toThrow(/wasn't found/);
    expect(() => pbStorePatch(before, { kind: "archive" }, "staff-2")).toThrow(PB_STORE_OTHER_STAFF);
    expect(() => pbStorePatch({ ...before, closed_at: "2026-12-01T00:00:00Z" }, { kind: "edit", input }, "staff-1")).toThrow(/closed/);
  });
  it("lists which fields a change touched", () => {
    expect(changedFields({ title: "A", price: 1, photos: ["x"] }, { title: "B", price: 1, photos: ["x", "y"] })).toEqual(["photos", "title"]);
  });

  function clients(opts: { logError?: boolean; updateRow?: unknown; row?: unknown }) {
    const logs: any[] = []; const updates: any[] = [];
    const listings = {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.row === undefined ? before : opts.row, error: null }) }) }),
      update: (patch: unknown) => { updates.push(patch); const chain: any = { eq: () => chain, select: () => ({ maybeSingle: async () => ({ data: opts.updateRow === undefined ? { id: "p1" } : opts.updateRow, error: null }) }) }; return chain; },
    };
    const db = { from: vi.fn(() => listings) };
    const admin = { from: vi.fn(() => ({ insert: async (row: unknown) => { logs.push(row); return { error: opts.logError && logs.length === 1 ? { message: "down" } : null }; } })) };
    return { db, admin, logs, updates };
  }
  it("records the history before changing the product", async () => {
    const c = clients({});
    await applyPbStoreChange({ db: c.db, admin: c.admin, userId: "staff-1" }, "p1", { kind: "edit", input });
    expect(c.logs).toHaveLength(1);
    expect(c.logs[0]).toMatchObject({ admin_id: "staff-1", action: "pb_store_product_edit", target_table: "listings", target_id: "p1" });
    expect(c.logs[0].before_state.quantity).toBe(8);
    expect(c.logs[0].after_state.quantity).toBe(5);
    expect(c.updates).toHaveLength(1);
  });
  it("changes nothing when the history cannot be written", async () => {
    const c = clients({ logError: true });
    await expect(applyPbStoreChange({ db: c.db, admin: c.admin, userId: "staff-1" }, "p1", { kind: "archive" })).rejects.toThrow(/Nothing was changed/);
    expect(c.updates).toHaveLength(0);
  });
  it("notes a refused update in the history and never touches another account's product", async () => {
    const refused = clients({ updateRow: null });
    await expect(applyPbStoreChange({ db: refused.db, admin: refused.admin, userId: "staff-1" }, "p1", { kind: "archive" })).rejects.toThrow(/couldn't be updated/);
    expect(refused.logs.map((l) => l.action)).toEqual(["pb_store_product_archive", "pb_store_product_archive_failed"]);
    const other = clients({});
    await expect(applyPbStoreChange({ db: other.db, admin: other.admin, userId: "staff-2" }, "p1", { kind: "archive" })).rejects.toThrow(PB_STORE_OTHER_STAFF);
    expect(other.logs).toHaveLength(0);
    expect(other.updates).toHaveLength(0);
  });
});
