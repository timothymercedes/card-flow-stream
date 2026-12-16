import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ update: vi.fn(), download: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (h: any) => h }; return b; } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/savedStories", () => ({ saveStoryToProfile: vi.fn() }));
vi.mock("@/lib/storyPublish", () => ({ storyPathOwned: () => true, storyPublishInput: { parse: (d: any) => d }, storyVerdict: () => ({ status: "approved", category: "card" }), bytesToBase64: () => "test-image", MAX_STORY_IMAGE_BYTES: 1000 }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: () => { const q: any = { update: (p: any) => { state.update(p); return q; }, eq: () => q, then: (resolve: any) => Promise.resolve({ error: null }).then(resolve) }; return q; },
  storage: { from: () => ({ download: () => { state.download(); return Promise.resolve({ data: new Blob(["test-only-image"], { type: "image/jpeg" }), error: null }); } }) },
} }));
import { publishStory } from "@/lib/storyPublish.functions";
const context = { userId: "member", supabase: { from: () => { const q: any = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: { username: "member" } }), insert: () => q, single: () => Promise.resolve({ data: { id: "story" }, error: null }) }; return q; }, functions: { invoke: () => Promise.resolve({ data: { allowed: true }, error: null }) } } };
beforeEach(() => vi.clearAllMocks());
describe("Story server approval boundary", () => {
  it("keeps uninspected videos pending even if a future generic verdict says approved", async () => {
    const result = await (publishStory as any)({ data: { mediaType: "video", path: "member/test.mp4" }, context });
    expect(result).toMatchObject({ ok: true, status: "pending" }); expect(state.update).not.toHaveBeenCalled(); expect(state.download).not.toHaveBeenCalled();
  });
  it("retains explicit inspected-image approval", async () => {
    expect(await (publishStory as any)({ data: { mediaType: "image", path: "member/test.jpg" }, context })).toMatchObject({ ok: true, status: "approved" });
    expect(state.download).toHaveBeenCalledOnce(); expect(state.update).toHaveBeenCalledWith({ moderation_status: "approved", moderation_category: "card" });
  });
});
