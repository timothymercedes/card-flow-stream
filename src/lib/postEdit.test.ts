import { describe, expect, it } from "vitest";
import { NOT_YOUR_POST } from "./postEdit";
import { saveOwnPostEdit, type EditDb } from "./postEdit.server";

const ID = "11111111-1111-4111-8111-111111111111";
function fake(row: Record<string, unknown> | null, opts: { failUpdate?: boolean } = {}) {
  const calls: { table: string; op: string; values?: Record<string, unknown> }[] = [];
  let current = row ? { ...row } : null;
  const db: EditDb = { from: (table) => ({
    select: () => { const f = { eq: () => f, select: () => f, maybeSingle: async () => ({ data: current, error: null }) }; return f; },
    insert: async (values) => { calls.push({ table, op: "insert", values }); return { data: null, error: null }; },
    update: (values) => { calls.push({ table, op: "update", values }); if (!opts.failUpdate && current) current = { ...current, ...values };
      const f = { eq: () => f, select: () => f, maybeSingle: async () => ({ data: opts.failUpdate ? null : current, error: null }) }; return f; },
  }) };
  return { db, calls, row: () => current };
}
const post = { id: ID, user_id: "ana", caption: "first", image_url: null, allow_comments: true, visibility: "public", deleted_at: null };

describe("editing a published post", () => {
  it("lets the author change the existing post, keeping the previous wording first", async () => {
    const f = fake(post);
    const saved = await saveOwnPostEdit(f.db, "ana", { source: "feed", id: ID, caption: " second " });
    expect(saved).toMatchObject({ id: ID, caption: "second", changed: true });
    expect(f.calls.map((c) => `${c.table}:${c.op}`)).toEqual(["post_edits:insert", "posts:update"]);
    expect(f.calls[0]?.values).toMatchObject({ post_id: ID, user_id: "ana", prev_caption: "first", action: "edit" });
    expect(f.row()?.["id"]).toBe(ID);
  });
  it("refuses another member and writes nothing", async () => {
    const f = fake(post);
    await expect(saveOwnPostEdit(f.db, "ben", { source: "feed", id: ID, caption: "hijack" })).rejects.toThrow(NOT_YOUR_POST);
    expect(f.calls).toEqual([]);
  });
  it("refuses a post that does not exist or was deleted", async () => {
    await expect(saveOwnPostEdit(fake(null).db, "ana", { source: "feed", id: ID, caption: "x" })).rejects.toThrow(NOT_YOUR_POST);
    const f = fake({ ...post, deleted_at: "2026-12-01T00:00:00Z" });
    await expect(saveOwnPostEdit(f.db, "ana", { source: "feed", id: ID, caption: "x" })).rejects.toThrow(NOT_YOUR_POST);
    expect(f.calls).toEqual([]);
  });
  it("saving without a change writes no record at all", async () => {
    const f = fake(post);
    expect(await saveOwnPostEdit(f.db, "ana", { source: "feed", id: ID, caption: "first", allowComments: true })).toMatchObject({ changed: false });
    expect(f.calls).toEqual([]);
  });
  it("never reports success when the change did not reach the post", async () => {
    await expect(saveOwnPostEdit(fake(post, { failUpdate: true }).db, "ana", { source: "feed", id: ID, caption: "second" })).rejects.toThrow("could not be saved");
  });
  it("needs text unless the post is a photo", async () => {
    await expect(saveOwnPostEdit(fake(post).db, "ana", { source: "feed", id: ID, caption: "  " })).rejects.toThrow("Write something");
    expect(await saveOwnPostEdit(fake({ ...post, image_url: "https://x/p.jpg" }).db, "ana", { source: "feed", id: ID, caption: "" })).toMatchObject({ caption: "", changed: true });
  });
  it("edits a profile post in place, including who can see it", async () => {
    const f = fake({ id: ID, user_id: "ana", caption: "note", allow_comments: true, audience: "only_me" });
    expect(await saveOwnPostEdit(f.db, "ana", { source: "personal", id: ID, audience: "public" })).toMatchObject({ audience: "public", changed: true });
    expect(f.calls).toEqual([{ table: "personal_social_posts", op: "update", values: { audience: "public" } }]);
  });
});
