import { beforeEach, describe, expect, it } from "vitest";
import { groupMediaAvailable, groupMediaFolder, loadGroupMessages, resetGroupMediaAvailability, sendGroupMedia, type GroupDb } from "./groupChat";
import { groupFileAllowed } from "./messaging";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
function fakeDb(reply: (columns: string) => Reply, rpc: (fn: string, args: unknown) => Reply = () => ({ data: { ok: true, id: "m1" }, error: null })) {
  const asked: string[] = []; const calls: Array<{ fn: string; args: unknown }> = [];
  const db: GroupDb = {
    rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve(rpc(fn, args)) as never; },
    from: () => ({ select: (columns: string) => { asked.push(columns); const q: any = { eq: () => q, order: () => q, limit: () => q, lt: () => q, not: () => q, then: (ok: (r: Reply) => unknown) => Promise.resolve(reply(columns)).then(ok) }; return q; } }),
  };
  return { db, asked, calls };
}
const row = { id: "m1", group_id: "g", sender_id: "u", sender_username: "ann", kind: "text", content: "hi", share: null, reply_to_id: null, mentions: [], pinned_at: null, edited_at: null, deleted_at: null, created_at: "2026-12-09T00:00:00Z" };

describe("group files", () => {
  beforeEach(() => resetGroupMediaAvailability());

  it("keeps the chat readable and text-only while the file step is not approved", async () => {
    const { db, asked } = fakeDb((columns) => columns.includes("attachment") ? { data: null, error: { code: "42703", message: "column chat_group_messages.attachment does not exist" } } : { data: [row], error: null });
    const r = await loadGroupMessages(db, "g");
    expect(r).toEqual({ status: "ok", value: [row] });
    expect(groupMediaAvailable()).toBe(false);
    await loadGroupMessages(db, "g");
    expect(asked.filter((c) => c.includes("attachment"))).toHaveLength(1);
  });
  it("offers files only after a read returned the file column", async () => {
    expect(groupMediaAvailable()).toBeNull();
    const { db } = fakeDb(() => ({ data: [{ ...row, attachment: null }], error: null }));
    await loadGroupMessages(db, "g");
    expect(groupMediaAvailable()).toBe(true);
  });
  it("does not mistake another failure for a missing file step", async () => {
    const { db } = fakeDb(() => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
    expect((await loadGroupMessages(db, "g")).status).toBe("error");
    expect(groupMediaAvailable()).toBeNull();
  });
  it("uploads into the sender's own folder for that group", () => {
    expect(groupMediaFolder("user-1", "group-9")).toBe("user-1/groups/group-9");
  });
  it("posts the uploaded file through the checked database step", async () => {
    const { db, calls } = fakeDb(() => ({ data: [], error: null }));
    const r = await sendGroupMedia(db, "g", { path: "u/groups/g/abcdefgh1.png", mime: "image/png", size: 10 }, "m0");
    expect(r.status).toBe("ok");
    expect(calls).toEqual([{ fn: "send_chat_group_media", args: { _group_id: "g", _attachment: { path: "u/groups/g/abcdefgh1.png", mime: "image/png", size: 10 }, _reply_to_id: "m0" } }]);
  });
  it("reports the step as unavailable before approval and shows a database refusal in plain words", async () => {
    const missing = fakeDb(() => ({ data: [], error: null }), () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }));
    expect((await sendGroupMedia(missing.db, "g", { path: "p", mime: "image/png", size: 1 })).status).toBe("unavailable");
    const refused = fakeDb(() => ({ data: [], error: null }), () => ({ data: null, error: { code: "42501", message: "That file is not in your own folder" } }));
    expect(await sendGroupMedia(refused.db, "g", { path: "p", mime: "image/png", size: 1 })).toEqual({ status: "refused", reason: "rule", message: "That file is not in your own folder" });
  });
  it("opens a group file only for a current member of an open group", () => {
    expect(groupFileAllowed("active", null)).toBe(true);
    for (const status of ["removed", "left", "invited", "declined", null, undefined]) expect(groupFileAllowed(status, null)).toBe(false);
    expect(groupFileAllowed("active", "2026-12-09T00:00:00Z")).toBe(false);
    expect(groupFileAllowed("active", undefined)).toBe(false);
  });
});
