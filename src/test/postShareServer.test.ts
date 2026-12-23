import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeSocial = vi.fn();
vi.mock("@/lib/socialInteractions.server", () => ({ authorizeSocial: (...a: unknown[]) => authorizeSocial(...a) }));
const authorizeMedia = vi.fn();
const relationship = vi.fn(async (..._a: unknown[]) => "follower");
const adminDb = { from: vi.fn() };
vi.mock("@/lib/personalProfileVisitor.server", () => ({ admin: async () => adminDb, authorizeMedia: (...a: unknown[]) => authorizeMedia(...a), assertIsolatedPersonalProfile: () => {}, relationship: (...a: unknown[]) => relationship(...a) }));
const testerHiddenFrom = vi.fn(async () => false);
vi.mock("@/lib/testerScope.server", () => ({ testerHiddenFrom: () => testerHiddenFrom() }));

import { applyRepost, listReposts, loadShareCard, readShareState, recordShare } from "@/lib/postShare.server";

const request = new Request("https://pullbidlive.com/");
const caller = {} as never;
type Result = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null };
/** A chainable stand-in for one table read or write that resolves to the given result. */
function table(result: Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit", "insert", "delete", "upsert"]) q[m] = () => q;
  q["maybeSingle"] = async () => result;
  q["then"] = (ok: (r: Result) => unknown) => Promise.resolve(result).then(ok);
  return q;
}

describe("shared post card", () => {
  beforeEach(() => { authorizeSocial.mockReset(); authorizeMedia.mockReset(); adminDb.from.mockReset(); });

  it("returns no content at all when the reader may not see the original", async () => {
    authorizeSocial.mockRejectedValue(new Error("This post is not available to you."));
    expect(await loadShareCard(caller, "reader", "feed", "p1", request)).toEqual({ available: false });
  });
  it("hides a feed post that is still in review from everyone but its author", async () => {
    authorizeSocial.mockResolvedValue({ user_id: "author", username: "ann", caption: "hi", created_at: "2026-12-01T00:00:00Z", moderation_status: "pending", image_url: "https://x/y.jpg" });
    expect(await loadShareCard(caller, "reader", "feed", "p1", request)).toEqual({ available: false });
    const own = await loadShareCard(caller, "author", "feed", "p1", request);
    expect(own).toMatchObject({ available: true, authorUsername: "ann", mine: true });
  });
  it("credits the original author and includes only media the reader may open", async () => {
    authorizeSocial.mockResolvedValue({ user_id: "author", caption: "my pull", created_at: "2026-12-01T00:00:00Z", allow_comments: true });
    adminDb.from.mockImplementation((name: string) => name === "personal_social_identities" ? table({ data: { username: "ann" } }) : table({ data: [{ id: "m1", kind: "image" }, { id: "m2", kind: "video" }] }));
    authorizeMedia.mockImplementation(async (_db: unknown, _viewer: unknown, id: string) => (id === "m2" ? { id } : null));
    const card = await loadShareCard(caller, "reader", "personal", "p1", request);
    expect(card).toMatchObject({ available: true, authorId: "author", authorUsername: "ann", mine: false, media: [{ id: "m2", kind: "video" }] });
  });
});

describe("repost records", () => {
  it("reports reposting as off, not broken, while its records do not exist", async () => {
    const db = { from: () => table({ data: null, error: { code: "PGRST205", message: "Could not find the table in the schema cache" } }) };
    expect(await readShareState(db as never, "me", "feed", "p1")).toEqual({ repostEnabled: false, reposted: false, repostCount: null });
  });
  it("reads the member's own repost and the total", async () => {
    const db = { from: () => table({ data: { id: "r1" }, error: null, count: 3 }) };
    expect(await readShareState(db as never, "me", "feed", "p1")).toEqual({ repostEnabled: true, reposted: true, repostCount: 3 });
  });
  it("treats a second repost by the same member as already done, so it is not counted or announced twice", async () => {
    expect(await applyRepost({ from: () => table({ error: null }) } as never, "me", "feed", "p1", true)).toBe(true);
    expect(await applyRepost({ from: () => table({ error: { code: "23505" } }) } as never, "me", "feed", "p1", true)).toBe(false);
  });
  it("never lets share counting fail the share itself", async () => {
    expect(await recordShare({ from: () => table({ error: { code: "PGRST205" } }) } as never, "me", "feed", "p1", "link", null)).toBe(false);
    expect(await recordShare({ from: () => table({ error: null }) } as never, "me", "feed", "p1", "message", "them")).toBe(true);
  });
});

describe("reposts on a member's profile", () => {
  const repost = { id: "r1", user_id: "shop", source: "feed", post_id: "p1", created_at: "2026-12-23T05:17:02Z" };
  const named = { rpc: async () => ({ data: [{ id: "shop", username: "TheOnePieceShop" }] }) } as never;
  /** identity: the saved social profile row (null when the member never customized one). */
  function profileDb(identity: { audience: string } | null, account: { id: string } | null = { id: "shop" }) {
    return { from: (name: string) => name === "personal_social_identities" ? table({ data: identity, error: null }) : name === "profiles" ? table({ data: account, error: null }) : table({ data: [repost], error: null }) } as never;
  }
  beforeEach(() => {
    relationship.mockReset(); relationship.mockResolvedValue("follower"); testerHiddenFrom.mockReset(); testerHiddenFrom.mockResolvedValue(false);
    authorizeSocial.mockReset(); authorizeSocial.mockResolvedValue({ user_id: "author", username: "ann", caption: "my pull", created_at: "2026-12-01T00:00:00Z", moderation_status: "approved" });
  });

  it("shows a member's reposts to visitors even when they never customized a social profile", async () => {
    const out = await listReposts(named, profileDb(null), "reader", { kind: "user", userId: "shop" }, request);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ reposterUsername: "TheOnePieceShop", mine: false, postId: "p1", card: { available: true, authorUsername: "ann" } });
  });
  it("keeps them hidden when the member chose Only me, from a blocked viewer and for an unknown account", async () => {
    expect((await listReposts(named, profileDb({ audience: "only_me" }), "reader", { kind: "user", userId: "shop" }, request)).items).toEqual([]);
    expect((await listReposts(named, profileDb(null, null), "reader", { kind: "user", userId: "shop" }, request)).items).toEqual([]);
    relationship.mockResolvedValue("blocked");
    expect((await listReposts(named, profileDb(null), "reader", { kind: "user", userId: "shop" }, request)).items).toEqual([]);
  });
  it("never shows the original when the visitor may not see it", async () => {
    authorizeSocial.mockRejectedValue(new Error("This post is not available to you."));
    const out = await listReposts(named, profileDb(null), "reader", { kind: "user", userId: "shop" }, request);
    expect(out.items[0]?.card).toEqual({ available: false });
  });
});
