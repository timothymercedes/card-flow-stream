import { describe, expect, it, vi } from "vitest";
import { latestChatRequest, readAuthorizedModChat, readAuthorizedAudienceChat } from "./streamChatAccess";

function fixture(allowed: boolean, afterRead?: () => void) {
  const state = { allowed, failure: false, reads: 0 };
  const rpc = vi.fn(async () => ({ data: state.allowed, error: state.failure ? {} : null }));
  const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => q,
    then: (resolve: any) => { state.reads++; afterRead?.(); return Promise.resolve({ data: [{ id: "message" }], error: null }).then(resolve); } };
  return { state, db: { rpc, from: () => q } };
}
describe("private stream payload reads", () => {
  it.each(["anonymous", "unrelated", "removed collaborator", "suspended administrator"])("denies %s before fetching chat", async () => {
    const f = fixture(false);
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).toBeNull();
    expect(f.state.reads).toBe(0);
  });
  it.each(["host", "current manual moderator", "current accepted collaborator"])("preserves %s chat access", async () => {
    const f = fixture(true);
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).toEqual([{ id: "message" }]);
    expect(f.db.rpc).toHaveBeenCalledTimes(2);
    expect(f.db.rpc).toHaveBeenCalledWith("is_stream_staff", { _stream_id: "stream", _user: "viewer" });
  });
  it("the same session loses access at the next request after withdrawal", async () => {
    const f = fixture(true);
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).not.toBeNull();
    f.state.allowed = false;
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).toBeNull();
    expect(f.state.reads).toBe(1);
  });
  it("rechecks grant withdrawal during read latency before releasing payload", async () => {
    const f = fixture(true, () => { f.state.allowed = false; });
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).toBeNull();
  });
  it("unknown authorization fails closed", async () => {
    const f = fixture(true); f.state.failure = true;
    expect(await readAuthorizedModChat(f.db, "stream", "viewer")).toBeNull();
    expect(f.state.reads).toBe(0);
  });
  it("account switch or a newer denial invalidates old allowed responses", () => {
    const requests = latestChatRequest();
    const beforeSwitch = requests.begin(); requests.cancel();
    expect(requests.current(beforeSwitch)).toBe(false);
    const allowed = requests.begin(); const denied = requests.begin();
    expect(requests.current(allowed)).toBe(false);
    expect(requests.current(denied)).toBe(true);
  });
  it("reads a bounded recent history and returns chronological messages", async () => {
    const order = vi.fn(), limit = vi.fn();
    const q: any = { select: () => q, eq: () => q,
      order: (...args: unknown[]) => { order(...args); return q; },
      limit: (value: number) => { limit(value); return q; },
      then: (resolve: any) => Promise.resolve({ data: [{ id: "newer" }, { id: "older" }], error: null }).then(resolve) };
    const db = { rpc: async () => ({ data: true, error: null }), from: () => q };
    expect(await readAuthorizedModChat(db, "stream", "viewer")).toEqual([{ id: "older" }, { id: "newer" }]);
    expect(order).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(limit).toHaveBeenCalledWith(200);
  });
});

describe("mixed-audience live chat reads (same table, fresh backend grant)", () => {
  function mixed(allowed: boolean, duringRead?: () => void) {
    const state = { allowed, privateReads: 0 };
    const rows = [{ id: "public", audience: "public", created_at: "2026-01-01" }, { id: "private", audience: "mods_only", created_at: "2026-01-02" }];
    const db = { rpc: vi.fn(async () => ({ data: state.allowed, error: null })), from: () => {
      let audience = "";
      const q: any = { select: () => q, eq: (key: string, value: string) => { if (key === "audience") audience = value; return q; },
        in: () => { audience = "private"; return q; }, order: () => q, limit: () => q,
        then: (resolve: any) => { if (audience === "private") { state.privateReads++; duringRead?.(); }
          return Promise.resolve({ data: rows.filter((row) => audience === "public" ? row.audience === "public" : row.audience !== "public"), error: null }).then(resolve); } };
      return q;
    } };
    return { db, state };
  }
  it("guests get public rows without calling private authorization", async () => {
    const f = mixed(false); expect((await readAuthorizedAudienceChat(f.db, "stream"))?.map((r: any) => r.id)).toEqual(["public"]);
    expect(f.db.rpc).not.toHaveBeenCalled(); expect(f.state.privateReads).toBe(0);
  });
  it.each(["unrelated", "removed moderator", "suspended admin"])("denies private rows to %s", async () => {
    const f = mixed(false); expect((await readAuthorizedAudienceChat(f.db, "stream", "viewer"))?.map((r: any) => r.id)).toEqual(["public"]);
    expect(f.state.privateReads).toBe(0);
  });
  it.each(["host", "current moderator", "current administrator"])("preserves authorized %s audience", async () => {
    const f = mixed(true); expect((await readAuthorizedAudienceChat(f.db, "stream", "viewer"))?.map((r: any) => r.id)).toEqual(["public", "private"]);
    expect(f.db.rpc).toHaveBeenCalledTimes(2);
  });
  it("drops private rows if authorization is withdrawn while reading", async () => {
    const f = mixed(true, () => { f.state.allowed = false; });
    expect((await readAuthorizedAudienceChat(f.db, "stream", "viewer"))?.map((r: any) => r.id)).toEqual(["public"]);
  });
});