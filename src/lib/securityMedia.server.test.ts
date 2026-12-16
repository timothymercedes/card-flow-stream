import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ db: null as any, actor: "viewer", active: true, ownerDeactivated: false, authError: false, downloads: 0, tables: {} as Record<string, any[]>, privacy: true, highlighted: false, lookupError: false, auditError: false, afterDownload: null as (() => void) | null }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => state.db }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return state.db; } }));
import { authorizeMedia, serveSecurityMedia } from "./securityMedia.server";

const storeId = "11111111-1111-4111-8111-111111111111";
const path = `${storeId}/member/photo.jpg`;
function dbFixture() {
  const db = {
    auth: { getUser: async () => ({ error: state.authError ? {} : null, data: { user: { id: state.actor } } }) },
    rpc: async (name: string, args?: any) => {
      if (name === "tester_account_ids") return { error: null, data: [] };
      if (name === "account_is_deactivated") return { error: state.lookupError ? {} : null, data: state.ownerDeactivated };
      if (name === "security_bazaar_media_products") {
        const { storageObjectPath } = await import("./securityMediaPolicy");
        const rows = (state.tables["bazaar_products"] ?? []).filter((p) => (!args._store || p.store_id === args._store)
          && p.images?.some((image: string) => (storageObjectPath(image, "bazaar-media") ?? image.split(/[?#]/)[0]) === args._ref));
        return { error: state.lookupError ? {} : null, data: rows.slice(0, 2) };
      }
      return { error: null, data: name === "security_actor_active" ? state.active : name === "story_is_highlighted" ? args?._story_id === "story-id" && state.highlighted : state.privacy };
    },
    from: (name: string) => {
      let rows = [...(state.tables[name] ?? [])];
      const q: any = {
        select: () => q,
        insert: async () => ({ error: state.auditError ? {} : null }),
        eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q; },
        in: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; },
        contains: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.every((v) => r[key]?.includes(v))); return q; },
        limit: (n: number) => { rows = rows.slice(0, n); return q; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: state.lookupError ? {} : null }),
        then: (resolve: any) => Promise.resolve({ data: rows, error: state.lookupError ? {} : null }).then(resolve),
      };
      return q;
    },
    storage: { from: () => ({ download: async () => { state.downloads++; state.afterDownload?.(); return { data: new Blob(["fixture image"], { type: "image/jpeg" }), error: null }; } }) },
  };
  return db;
}
const request = (kind: string, ref: string, signedIn = true, review = false) => new Request(`https://app.invalid/api/secure-media?kind=${kind}&ref=${encodeURIComponent(ref)}${review ? "&review=1&reason=Fixture%20review" : ""}`, { method: "POST", headers: signedIn ? { Authorization: "Bearer fixture-session" } : {} });

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://backend.invalid");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "fixture-public");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External requests forbidden in this test."); }));
  state.actor = "viewer"; state.active = true; state.authError = false; state.downloads = 0;
  state.privacy = true; state.highlighted = false; state.lookupError = false; state.ownerDeactivated = false;
  state.auditError = false; state.afterDownload = null;
  state.tables = {
    user_roles: [], bazaar_stores: [{ id: storeId, status: "active", owner_id: "store-owner", logo_url: null, cover_url: null }],
    bazaar_store_members: [{ store_id: storeId, user_id: "member", role: "catalog" }],
    bazaar_products: [{ id: "product", store_id: storeId, status: "published", images: [path] }],
    insurance_claim_evidence: [{ id: "evidence-id", claim_id: "claim-id", uploaded_by: "claimant", file_path: "claimant/order-id/photo.jpg" }],
    insurance_claims: [{ id: "claim-id", claimant_user_id: "claimant", order_id: "order-id" }],
    orders: [{ id: "order-id", buyer_id: "buyer", seller_id: "seller" }],
    stories: [{ id: "story-id", user_id: "story-owner", image_url: "story-owner/photo.jpg", visibility: "public", deleted_at: null, retain_until: null, expires_at: "2099-01-01T00:00:00Z", moderation_status: "approved" }],
    user_blocks: [],
  };
  state.db = dbFixture();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("actual media handler with mock database/storage only", () => {
  it("serves active public Bazaar bytes anonymously without a reusable URL or caching", async () => {
    const response = await serveSecurityMedia(request("bazaar", path, false));
    expect(response.status).toBe(200);
    expect(response.headers.get("Location")).toBeNull();
    expect(response.headers.get("Cache-Control")?.includes("no-store")).toBe(true);
    expect(state.downloads).toBe(1);
  });
  it("a formerly usable public reference stops at the very next read after suspension", async () => {
    const ref = request("bazaar", path, false);
    expect((await serveSecurityMedia(ref)).status).toBe(200);
    const s = state.tables["bazaar_stores"]?.[0]; if (s) s.status = "suspended";
    expect((await serveSecurityMedia(ref)).status).toBe(404);
    expect(state.downloads).toBe(1);
  });
  it("membership deletion removes private media access without relying on cached roles", async () => {
    state.actor = "member";
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.status = "draft";
    const ref = request("bazaar", path);
    expect((await serveSecurityMedia(ref)).status).toBe(200);
    state.tables["bazaar_store_members"] = [];
    expect((await serveSecurityMedia(ref)).status).toBe(404);
    expect(state.downloads).toBe(1);
  });
  it.each(["claimant", "buyer", "seller", "owner", "admin"])("serves claim bytes to current %s", async (who) => {
    state.actor = who;
    if (["owner", "admin"].includes(who)) state.tables["user_roles"] = [{ user_id: who, role: who }];
    expect((await serveSecurityMedia(request("claim", "evidence-id"))).status).toBe(200);
  });
  it("former admin loses the same evidence reference on the next request", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "admin" }];
    const ref = request("claim", "evidence-id");
    expect((await serveSecurityMedia(ref)).status).toBe(200);
    state.tables["user_roles"] = [];
    expect((await serveSecurityMedia(ref)).status).toBe(404);
    expect(state.downloads).toBe(1);
  });
  it("anonymous and unrelated users cannot read claims", async () => {
    expect((await serveSecurityMedia(request("claim", "evidence-id", false))).status).toBe(404);
    expect((await serveSecurityMedia(request("claim", "evidence-id"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("suspended administrator is denied before any privileged file access", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "admin" }]; state.active = false;
    expect((await serveSecurityMedia(request("claim", "evidence-id"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("missing evidence is denied even to owner", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "owner" }];
    expect((await serveSecurityMedia(request("claim", "missing"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("retained story reference stops working when moderator role is removed", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "moderator" }];
    const s = state.tables["stories"]?.[0]; if (s) { s.deleted_at = "2026-01-01"; s.retain_until = "2099-01-01"; }
    const ref = request("story", "story-id", true, true);
    expect((await serveSecurityMedia(ref)).status).toBe(200);
    state.tables["user_roles"] = [];
    expect((await serveSecurityMedia(ref)).status).toBe(404);
    expect(state.downloads).toBe(1);
  });
  it("blocks expired retained content and ordinary deleted-story reads", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "admin" }];
    const s = state.tables["stories"]?.[0]; if (s) { s.deleted_at = "2026-01-01"; s.retain_until = "2026-01-02"; }
    expect((await serveSecurityMedia(request("story", "story-id", true, true))).status).toBe(404);
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("applies public story privacy, expiry, highlights and bidirectional blocks", async () => {
    state.privacy = false;
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
    state.privacy = true;
    const s = state.tables["stories"]?.[0]; if (s) s.expires_at = "2026-01-01";
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
    state.highlighted = true;
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(200);
    state.tables["user_blocks"] = [{ blocker_id: "story-owner", blocked_id: state.actor }];
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
  });
  it("rejects story references pointing at another owner's folder", async () => {
    const s = state.tables["stories"]?.[0]; if (s) s.image_url = "another-owner/photo.jpg";
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("refuses a deactivated creator's highlighted story before downloading", async () => {
    state.ownerDeactivated = true; state.highlighted = true;
    expect((await serveSecurityMedia(request("story", "story-id"))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("never fetches an arbitrary external host or returns a stored public URL", async () => {
    expect((await serveSecurityMedia(request("bazaar", "https://evil.invalid/photo", false))).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("serves catalog-associated supplier images using Worker-safe nonfollowing fetch", async () => {
    const ref = "https://cdn.shopify.com/fixture.jpg";
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.images = [ref];
    vi.mocked(fetch).mockResolvedValue(new Response("fixture image", { headers: { "Content-Type": "image/jpeg" } }));
    expect((await serveSecurityMedia(request("bazaar", ref, false))).status).toBe(200);
    expect(fetch).toHaveBeenCalledWith(new URL(ref), expect.objectContaining({ redirect: "manual" }));
  });
  it("refuses supplier redirects without following or revealing the destination", async () => {
    const ref = "https://cdn.shopify.com/fixture.jpg";
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.images = [ref];
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 302, headers: { Location: "https://elsewhere.invalid/fixture.jpg" } }));
    const response = await serveSecurityMedia(request("bazaar", ref, false));
    expect(response.status).toBe(404);
    expect(response.headers.get("Location")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("fails closed and emits only fixed errors on lookup failures", async () => {
    state.lookupError = true;
    const response = await serveSecurityMedia(request("bazaar", path, false));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Media unavailable.");
    expect(state.downloads).toBe(0);
  });
  it("rejects malformed caller authentication", async () => {
    state.authError = true;
    expect((await serveSecurityMedia(request("bazaar", path))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it("private owner draft preview remains available without public access", async () => {
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.status = "draft";
    expect(await authorizeMedia(state.db, null, "bazaar", path, false)).toBeNull();
    expect(!!await authorizeMedia(state.db, { id: "store-owner", active: true, roles: [] }, "bazaar", path, false)).toBe(true);
  });
  it("denies bytes if staff authority is removed during the download", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "admin" }];
    state.afterDownload = () => { state.tables["user_roles"] = []; };
    expect((await serveSecurityMedia(request("claim", "evidence-id"))).status).toBe(404);
  });
  it("requires a recorded review reason and refuses audit failure", async () => {
    state.tables["user_roles"] = [{ user_id: state.actor, role: "moderator" }];
    const noReason = new Request("https://app.invalid/api/secure-media?kind=story&ref=story-id&review=1", { method: "POST", headers: { Authorization: "Bearer fixture-session" } });
    expect((await serveSecurityMedia(noReason)).status).toBe(404);
    state.auditError = true;
    expect((await serveSecurityMedia(request("story", "story-id", true, true))).status).toBe(404);
  });
  it("suspension during storage latency prevents releasing Bazaar bytes", async () => {
    state.afterDownload = () => { const s = state.tables["bazaar_stores"]?.[0]; if (s) s.status = "suspended"; };
    expect((await serveSecurityMedia(request("bazaar", path, false))).status).toBe(404);
  });
  it("membership removal during storage latency prevents private photo delivery", async () => {
    state.actor = "member"; const p = state.tables["bazaar_products"]?.[0]; if (p) p.status = "draft";
    state.afterDownload = () => { state.tables["bazaar_store_members"] = []; };
    expect((await serveSecurityMedia(request("bazaar", path))).status).toBe(404);
  });
  it("genuine supplier draft association no longer grants anonymous photo access", async () => {
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.status = "draft";
    state.tables["bazaar_supplier_product_links"] = [{ product_id: "product", bazaar_suppliers: { is_demo: false, kind: "cj" } }];
    expect((await serveSecurityMedia(request("bazaar", path, false))).status).toBe(404);
    expect(state.downloads).toBe(0);
  });
  it.each(["public", "sign", "authenticated"])("preserves published legacy %s object references but denies after suspension", async (kind) => {
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.images = [`https://backend.invalid/storage/v1/object/${kind}/bazaar-media/${path}?token=fixture`];
    expect((await serveSecurityMedia(request("bazaar", path, false))).status).toBe(200);
    const s = state.tables["bazaar_stores"]?.[0]; if (s) s.status = "suspended";
    expect((await serveSecurityMedia(request("bazaar", path, false))).status).toBe(404);
  });
  it("matches supplier versioned references without returning or forwarding query capabilities", async () => {
    const p = state.tables["bazaar_products"]?.[0]; if (p) p.images = ["https://cdn.shopify.com/fixture.jpg?v=123"];
    vi.mocked(fetch).mockResolvedValue(new Response("fixture image", { headers: { "Content-Type": "image/jpeg" } }));
    const response = await serveSecurityMedia(request("bazaar", "https://cdn.shopify.com/fixture.jpg", false));
    expect(response.status).toBe(200); expect(response.headers.get("Location")).toBeNull();
    expect(fetch).toHaveBeenCalledWith(new URL("https://cdn.shopify.com/fixture.jpg"), expect.objectContaining({ redirect: "manual" }));
  });
});