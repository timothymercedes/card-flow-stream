import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ userId: "viewer" as string | null, reads: [] as string[], token: "" as string, blocks: [] as { blocker_id: string; blocked_id: string }[], profileReads: [] as (string | undefined)[] }));
function query(table: string) {
  state.reads.push(table);
  let rows: any[] = table === "community_posts" ? [{ id: "11111111-1111-4111-8111-111111111111", user_id: "author", body: "post", like_count: 7, community_id: "22222222-2222-4222-8222-222222222222" }]
    : table === "profiles" ? [{ id: "author", username: "Collector" }]
    : table === "user_blocks" ? state.blocks
    : [{ post_id: "11111111-1111-4111-8111-111111111111", user_id: "viewer" }, { post_id: "33333333-3333-4333-8333-333333333333", user_id: "victim" }];
  const q: any = { select: () => q, order: () => q, limit: () => q, or: () => q,
    eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q; },
    in: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; },
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve) };
  return q;
}
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validator: any = (v: any) => v; let authenticated = false;
  const b: any = { middleware: () => { authenticated = true; return b; }, inputValidator: (v: any) => { validator = v; return b; }, handler: (handler: any) => async (input: any) => {
    if (authenticated && !state.userId) throw new Error("Authentication required.");
    return handler({ data: validator(input.data), context: { userId: state.userId, supabase: { from: query } } });
  } }; return b;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query, rpc: async () => ({ data: [], error: null }), auth: { getUser: async () => ({ data: { user: state.token ? { id: "viewer" } : null } }) } } }));
vi.mock("@tanstack/react-start/server", () => ({ getRequestHeader: () => (state.token ? `Bearer ${state.token}` : undefined) }));
vi.mock("./securityAccount.server", () => ({ requestReadClient: (authorization?: string) => ({ rpc: async (name: string) => {
  if (name !== "public_profiles_by_ids") throw new Error("unexpected rpc");
  state.profileReads.push(authorization);
  // Mirrors the database rule: signed-out callers get seller profiles only.
  return { data: authorization ? [{ id: "author", username: "realname", avatar_url: null }] : [], error: null };
} }) }));
import { getCommunityFeed, getMyCommunityLikes } from "./communities.functions";
const communityId = "22222222-2222-4222-8222-222222222222", postId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { state.userId = "viewer"; state.reads = []; state.token = ""; state.blocks = []; state.profileReads = []; });
describe("actual community endpoint ownership", () => {
  it("preserves public feed and aggregate counts with no private engagement query", async () => {
    state.userId = null;
    const posts = await getCommunityFeed({ data: { communityId } });
    expect(posts[0]?.like_count).toBe(7); expect(posts[0]?.liked_by_me).toBe(false);
    expect(state.reads.includes("community_post_likes")).toBe(false);
  });
  it("names authors only through the caller-level profile projection", async () => {
    const anon = await getCommunityFeed({ data: { communityId } });
    expect(anon[0]?.author_username).toBe("Collector");
    expect(state.profileReads).toEqual([undefined]);
    expect(state.reads.includes("profiles")).toBe(false);
    state.token = "t";
    const signedIn = await getCommunityFeed({ data: { communityId } });
    expect(signedIn[0]?.author_username).toBe("realname");
    expect(state.profileReads[1]).toBe("Bearer t");
  });
  it("hides feed posts from people the signed-in viewer blocked or who blocked them", async () => {
    state.token = "t";
    state.blocks = [{ blocker_id: "author", blocked_id: "viewer" }];
    expect(await getCommunityFeed({ data: { communityId } })).toEqual([]);
    state.blocks = [{ blocker_id: "viewer", blocked_id: "author" }];
    expect(await getCommunityFeed({ data: { communityId } })).toEqual([]);
    state.blocks = [];
    expect((await getCommunityFeed({ data: { communityId } })).length).toBe(1);
  });
  it("rejects the original victim viewerId attack before database reads", async () => {
    await expect((getCommunityFeed as any)({ data: { communityId, viewerId: "victim" } })).rejects.toThrow();
    expect(state.reads.length).toBe(0);
  });
  it("returns only the verified caller's likes, never another user's indicators", async () => {
    expect(await getMyCommunityLikes({ data: { postIds: [postId, "33333333-3333-4333-8333-333333333333"] } })).toEqual([postId]);
  });
  it("anonymous calls to private liked activity are denied", async () => {
    state.userId = null;
    await expect(getMyCommunityLikes({ data: { postIds: [postId] } })).rejects.toThrow("Authentication required.");
    expect(state.reads.length).toBe(0);
  });
  it("the private endpoint rejects user ID substitution", async () => {
    await expect((getMyCommunityLikes as any)({ data: { postIds: [postId], userId: "victim" } })).rejects.toThrow();
    expect(state.reads.length).toBe(0);
  });
});