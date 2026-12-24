import { describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown; count?: number | null };
function table(result: Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "or", "order", "limit"]) q[m] = () => q;
  q["maybeSingle"] = async () => result;
  q["then"] = (ok: (r: Result) => unknown) => Promise.resolve(result).then(ok);
  return q;
}
const blockReads = vi.fn();
const admin = {
  from: (name: string) => { if (name === "user_blocks") { blockReads(); return table({ data: [], error: null }); } return table({ data: [{ id: "c1", user_id: "u2", content: "secret comment", created_at: "2026-12-01T00:00:00Z" }], error: null, count: 1 }); },
  rpc: async (fn: string) => fn === "social_reaction_summary" ? { data: [{ kind: "post", target_id: "x", reaction: "love", count: 3, mine: false }], error: null } : { data: [], error: null },
};
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: admin }));

import { readSocialThreads } from "@/lib/socialInteractions.server";

const SEEN = "11111111-1111-4111-8111-111111111111", HIDDEN = "22222222-2222-4222-8222-222222222222";
// The reader's own connection: row-level rules return the first post and nothing for the second.
const caller = {
  from: () => { let id = ""; const q: Record<string, unknown> = {}; q["select"] = () => q; q["eq"] = (_c: string, v: string) => { id = v; return q; }; q["maybeSingle"] = async () => ({ data: id === SEEN ? { id, user_id: "me" } : null, error: null }); return q; },
  rpc: async () => ({ data: [{ id: "u2", username: "ann" }], error: null }),
};

describe("reactions and comments for several posts at once", () => {
  it("answers each post by its own rule and reads the block list once", async () => {
    const out = await readSocialThreads(caller as never, "me", [{ source: "feed", postId: SEEN, limit: 100 }, { source: "feed", postId: HIDDEN, limit: 100 }], new Request("https://pullbidlive.com/"));
    expect(out[0]).toMatchObject({ ok: true, owner: true });
    expect(out[0]?.ok && out[0].comments[0]?.username).toBe("ann");
    // A post the reader may not see carries nothing at all, even though the other post in the same request loaded.
    expect(out[1]).toEqual({ ok: false });
    expect(blockReads).toHaveBeenCalledTimes(1);
  });
});
